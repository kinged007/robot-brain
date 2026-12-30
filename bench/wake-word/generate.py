"""Download models and speech, then build the tune and test audio sets."""

import argparse
import hashlib
import json
import multiprocessing as mp
import shutil
import tarfile
import urllib.request
from pathlib import Path

import numpy as np
import onnx
import onnxruntime
import soundfile as sf
from piper import PiperVoice, SynthesisConfig
from piper.config import PiperConfig
from piper.patch_voice_with_alignment import add_alignment_output
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

SR = 16000
# One inference thread per process.
WORKERS = 3
GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
OPENSLR = "https://www.openslr.org/resources/12"
ARCHIVES = {
    "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01": f"{GH}/kws-models",
    "sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20": f"{GH}/kws-models",
    "vits-piper-en_US-libritts_r-medium": f"{GH}/tts-models",
    "vits-piper-en_GB-vctk-medium": f"{GH}/tts-models",
    "dev-clean": OPENSLR,
    "test-clean": OPENSLR,
}

PHRASES = {
    "hey_robot": ("hey robot", ["hey Robert", "the robot is broken", "a robot can do that",
                                "hey Rob, wait", "they rowed the boat", "say robot"]),
    "okay_robot": ("okay robot", ["okay Robert", "the robot is okay", "okay, row the boat",
                                  "okay Rob", "a robot can do that", "oh, a robot"]),
    "hey_jarvis": ("hey jarvis", ["hey Travis", "the jar is empty", "hey Jarvey",
                                  "they harvest it", "Jervis was here", "hey, the car is this"]),
    "hey_computer": ("hey computer", ["the computer is slow", "hey commuter", "they compute it",
                                      "a new computer", "hey, come here", "hay compost"]),
}
COMMANDS = ["turn left", "turn right", "go forward", "stop now", "come here",
            "what time is it", "move back a bit", "find the kitchen", "open the door",
            "follow me", "look up", "tell me a joke"]

SPLITS = {
    "tune": {"libritts": 40, "vctk": 20, "libri": "dev-clean", "conditions": 4},
    "test": {"libritts": 60, "vctk": 30, "libri": "test-clean", "conditions": 8},
}
VOICES = {"libritts": ("vits-piper-en_US-libritts_r-medium", "en_US-libritts_r-medium"),
          "vctk": ("vits-piper-en_GB-vctk-medium", "en_GB-vctk-medium")}
CONDITIONS = ["clean", "babble10", "babble5", "babble0", "motor10", "motor5", "motor0", "far"]
CASES = ["alone", "onebreath", "pause"]
SPEEDS = [0.8, 1.0, 1.2, 1.45]


def fetch(data):
    (data / "dl").mkdir(parents=True, exist_ok=True)
    for name, base in ARCHIVES.items():
        ext = ".tar.gz" if name.endswith("clean") else ".tar.bz2"
        archive, out = data / "dl" / (name + ext), data / "x" / name
        if out.exists():
            continue
        # Both steps write to a .part path first, so an interrupted run repeats them.
        if not archive.exists():
            print("downloading", name, flush=True)
            urllib.request.urlretrieve(f"{base}/{name}{ext}", f"{archive}.part")
            Path(f"{archive}.part").rename(archive)
        print(name, hashlib.sha256(archive.read_bytes()).hexdigest(), flush=True)
        part = data / "x" / f"{name}.part"
        shutil.rmtree(part, ignore_errors=True)
        part.mkdir(parents=True)
        with tarfile.open(archive) as tar:
            tar.extractall(part, filter="data")
        part.rename(out)


def voice_paths(data, key):
    archive, stem = VOICES[key]
    return data / "x" / archive / archive / f"{stem}.onnx", data / "tts" / f"{stem}.onnx"


def patch_voices(data):
    """Add the per-phoneme duration output that gives the end of the phrase."""
    for key in VOICES:
        src, patched = voice_paths(data, key)
        if not patched.exists():
            patched.parent.mkdir(exist_ok=True)
            model = onnx.load(src)
            add_alignment_output(model)
            onnx.save(model, patched)


def voice_config(data, key):
    return PiperConfig.from_dict(json.loads(Path(f"{voice_paths(data, key)[0]}.json").read_text()))


def load_voice(data, key):
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 1
    session = onnxruntime.InferenceSession(voice_paths(data, key)[1], options, providers=["CPUExecutionProvider"])
    return PiperVoice(session=session, config=voice_config(data, key))


def tts(voice, text, sid, speed, phrase_words=0):
    """Return 16 kHz audio and, if phrase_words is set, the sample where that many words end."""
    config = SynthesisConfig(speaker_id=sid, length_scale=voice.config.length_scale / speed)
    chunks = list(voice.synthesize(text, config, include_alignments=True))
    audio = np.concatenate([c.audio_float_array for c in chunks])
    rate = chunks[0].sample_rate
    end = 0
    if phrase_words:
        spaces = 0
        for item in chunks[0].phoneme_alignments:
            if item.phoneme == " ":
                spaces += 1
            if spaces == phrase_words or item.phoneme in ".!?$":
                break
            end += item.num_samples
        if spaces < phrase_words - 1 or (spaces < phrase_words and item.phoneme not in ".!?$"):
            raise ValueError(f"unexpected word boundaries for {text!r}")
    return resample_poly(audio, SR, rate).astype(np.float32), int(end * SR / rate)


def active_rms(x):
    frames = x[: len(x) // 320 * 320].reshape(-1, 320)
    power = (frames**2).mean(1)
    return float(np.sqrt(power[power > power.max() * 1e-3].mean()))


def motor(n, rng):
    """Harmonics of a drifting fundamental plus low-passed broadband noise."""
    t = np.arange(n) / SR
    f0 = rng.uniform(60, 180) * (1 + 0.03 * np.sin(2 * np.pi * rng.uniform(0.2, 1.0) * t))
    phase = 2 * np.pi * np.cumsum(f0) / SR
    hum = sum(np.sin(k * phase + rng.uniform(0, 6.3)) / k**0.7 for k in range(1, 25))
    hiss = sosfilt(butter(2, 2500, fs=SR, output="sos"), rng.standard_normal(n))
    x = hum / np.std(hum) + 0.6 * hiss / np.std(hiss)
    return (x / np.std(x)).astype(np.float32)


def room(x, rng, rt60=0.5):
    n = int(rt60 * SR)
    tail = rng.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n)
    tail[: int(0.005 * SR)] = 0
    tail /= np.linalg.norm(tail)
    tail[0] = 1.0
    return fftconvolve(x, tail)[: len(x)].astype(np.float32)


class Babble:
    def __init__(self, files):
        self.files = files

    def __call__(self, n, rng):
        out = np.zeros(n, np.float32)
        for _ in range(3):
            voice = np.zeros(0, np.float32)
            while len(voice) < n:
                x = sf.read(self.files[rng.integers(len(self.files))], dtype="float32")[0]
                voice = np.concatenate([voice, x / active_rms(x)])
            start = rng.integers(len(voice) - n + 1)
            out += voice[start : start + n]
        return out / np.sqrt((out**2).mean())


def mix(speech, condition, babble, rng):
    """Place speech between 1.5 s of lead-in and 2 s of tail and add the condition's noise."""
    level = 10 ** (-23 / 20)
    speech = speech * level / active_rms(speech)
    pad = np.zeros(int(1.5 * SR), np.float32)
    x = np.concatenate([pad, speech, np.zeros(2 * SR, np.float32)])
    if condition == "clean":
        noise, snr = rng.standard_normal(len(x)).astype(np.float32), 50
    elif condition == "far":
        x, level = room(x, rng) * 0.1, level * 0.1
        noise, snr = motor(len(x), rng), 15
    else:
        kind = condition.rstrip("0123456789")
        snr = int(condition[len(kind):])
        noise = (babble if kind == "babble" else motor)(len(x), rng)
    x = x + noise * level * 10 ** (-snr / 20)
    return (np.clip(x, -1, 1) * 32767).astype(np.int16)


class Store:
    """All clips of one set in a single int16 file plus a JSON manifest."""

    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path, self.file, self.items, self.n = path, open(f"{path}.pcm", "wb"), [], 0

    def add(self, pcm, **meta):
        self.file.write(pcm.tobytes())
        self.items.append(dict(meta, start=self.n, len=len(pcm)))
        self.n += len(pcm)

    def close(self):
        self.file.close()
        # The manifest is written last, so its presence marks a finished set.
        Path(f"{self.path}.json").write_text(json.dumps(self.items))
        print(self.path.name, len(self.items), "clips", f"{self.n / SR / 3600:.2f} h", flush=True)


def speakers(data):
    rng = np.random.default_rng(1)
    pool = {k: list(rng.permutation(voice_config(data, k).num_speakers)) for k in VOICES}
    return {split: [(k, int(pool[k].pop())) for k in pool for _ in range(cfg[k])]
            for split, cfg in SPLITS.items()}


def build_set(job):
    data, split, name = job
    if (data / "audio" / f"{split}-{name}{'' if name.startswith('speech') else '-pos'}.json").exists() and (
            name.startswith("speech") or (data / "audio" / f"{split}-{name}-near.json").exists()):
        return
    cfg = SPLITS[split]
    libri = sorted((data / "x" / cfg["libri"]).rglob("*.flac"))
    order = np.random.default_rng(2).permutation(len(libri))
    # Babble and negatives use different utterances.
    babble = Babble([libri[i] for i in order[::2]])
    ordinary = [libri[i] for i in order[1::2]]
    rng = np.random.default_rng([3, len(split), list(PHRASES).index(name) if name in PHRASES else 0])
    if name == "speech":
        store, total = Store(data / "audio" / f"{split}-speech"), 0
        for path in ordinary if split == "tune" else libri:
            x = sf.read(path, dtype="int16")[0]
            store.add(x)
            total += len(x) / SR
            if total > {"tune": 3600, "test": 10**9}[split]:
                break
        store.close()
    elif name == "speechnoisy":
        noisy, total = Store(data / "audio" / f"{split}-speechnoisy"), 0
        for i, path in enumerate(ordinary):
            x = sf.read(path, dtype="float32")[0]
            noisy.add(mix(x, ["motor10", "babble10", "far"][i % 3], babble, rng))
            total += len(x) / SR
            if total > {"tune": 900, "test": 3600}[split]:
                break
        noisy.close()
    else:
        phrase, near = PHRASES[name]
        voices = {k: load_voice(data, k) for k in VOICES}
        pos, neg = Store(data / "audio" / f"{split}-{name}-pos"), Store(data / "audio" / f"{split}-{name}-near")
        words = len(phrase.split())
        for i, (voice_key, sid) in enumerate(speakers(data)[split]):
            voice = voices[voice_key]
            for c, case in enumerate(CASES):
                speed = SPEEDS[(i + c) % len(SPEEDS)]
                command = COMMANDS[rng.integers(len(COMMANDS))]
                if case == "onebreath":
                    speech, end = tts(voice, f"{phrase} {command}", sid, speed, words)
                else:
                    speech, end = tts(voice, f"{phrase}.", sid, speed, words)
                    if case == "pause":
                        gap = np.zeros(int(rng.uniform(0.3, 1.0) * SR), np.float32)
                        speech = np.concatenate([speech, gap, tts(voice, f"{command}.", sid, speed)[0]])
                for k in range(cfg["conditions"]):
                    step = 8 // cfg["conditions"]
                    condition = CONDITIONS[k * step + i % step]
                    pos.add(mix(speech, condition, babble, rng), case=case, condition=condition,
                            speaker=f"{voice_key}:{sid}", speed=speed,
                            end=(int(1.5 * SR) + end) / SR)
            for j, text in enumerate(near):
                speech = tts(voice, f"{text}.", sid, SPEEDS[(i + j) % len(SPEEDS)])[0]
                neg.add(mix(speech, CONDITIONS[(i + j) % 8], babble, rng), text=text)
        pos.close()
        neg.close()


def build(data):
    patch_voices(data)
    jobs = [(data, split, name) for split in SPLITS for name in [*PHRASES, "speech", "speechnoisy"]]
    with mp.Pool(WORKERS) as pool:
        pool.map(build_set, jobs, chunksize=1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=Path(__file__).parent / "data")
    args = parser.parse_args()
    fetch(args.data.resolve())
    build(args.data.resolve())
