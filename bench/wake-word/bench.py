"""Stream the generated audio through sherpa-onnx keyword spotting and report the results.

  bench.py keywords   write the encoded keyword lines
  bench.py app        repeat the app's own lead-in measurement with the settings it uses today
  bench.py phase      show how detection depends on the audio that precedes the phrase
  bench.py tune       sweep model, score, threshold, trailing blanks and paths on the tune set
  bench.py test       score the selected settings on the test set (speakers not used for tuning)
  bench.py paths      after test: check 4, 8 and 16 active paths and add the test rows they need
  bench.py pron       hey_robot: clean one-breath misses, extra pronunciations, sensitivity
  bench.py cost       CPU time per second of audio, relative to what the app runs today
"""

import argparse
import json
import multiprocessing as mp
import os
import time
from pathlib import Path

import numpy as np
import sherpa_onnx
from sherpa_onnx import text2token

from generate import CASES, COMMANDS, CONDITIONS, PHRASES, SPEEDS, SR, Babble, mix

HERE = Path(__file__).parent
GIGA = "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"
ZHEN = "sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20"
CHUNK = SR // 10
# Streams decoded together. Detections are the same as with one stream, at under half the compute.
BATCH = 16
# Processes, one inference thread each.
WORKERS = 3
# False wakes per hour of speech that a selected setting may not exceed on the tune set.
FA_BUDGET = 10.0


def variant(directory, family, stem, int8):
    files = {k: f"{k}-{stem}{'.int8' if int8 and k != 'decoder' else ''}.onnx" for k in ("encoder", "decoder", "joiner")}
    return dict(dir=directory, family=family, **files)


G, Z16, Z8 = "epoch-12-avg-2-chunk-16-left-64", "epoch-13-avg-2-chunk-16-left-64", "epoch-13-avg-2-chunk-8-left-64"
MODELS = {
    "giga-fp32": variant(GIGA, "giga", G, False),
    "giga-int8": variant(GIGA, "giga", G, True),
    "zhen-c16-fp32": variant(ZHEN, "zhen", Z16, False),
    "zhen-c16-int8": variant(ZHEN, "zhen", Z16, True),
    "zhen-c8-fp32": variant(ZHEN, "zhen", Z8, False),
    "zhen-c8-int8": variant(ZHEN, "zhen", Z8, True),
}
# The library's defaults.
APP_DEFAULT = dict(score=1.5, threshold=0.25, blanks=2, paths=4, gate=False)
# What the app runs today.
APP_TODAY = dict(model="giga-int8", score=1.5, threshold=0.25, blanks=1, paths=4, gate=False)
# Seconds of extra lead-in, spread over the clips. It covers two periods of the engine's silence reset.
EXTRA_LEAD = 3.2
# Chunks of audio replayed into the new stream when the gate restarts it.
PREROLL = 3
# Per set: seconds of speech, or for "pos" and "near" the share of clips (0: all, 2: half, 4: quarter).
TUNE = {"pos": 4, "near": 4, "speech": 600, "speechnoisy": 300}
# The sensitivity extension needs at least 1 h of speech to tell false wake rates apart.
EXTEND = {"pos": 2, "near": 4, "speech": 3600, "speechnoisy": 900}
EXTENSION = [(5.0, 0.02), (5.0, 0.01), (8.0, 0.02), (8.0, 0.01)]
# Every test row hears every held-out clip. The recommendation and its int8 form also hear all test speech.
TEST = {"pos": 0, "near": 0, "speech": 0, "speechnoisy": 0}
COMPARE = {"pos": 0, "near": 0, "speech": 1800, "speechnoisy": 900}
TUNE_FULL = {"pos": 0, "near": 0, "speech": 3600, "speechnoisy": 900}
# Conditions that stand for normal use. The miss target applies to them.
NORMAL = ["clean", "babble10", "motor10"]


# What the app ships now, all int8 with the gate.
SHIPPED = {
    pid: dict(model=model, score=score, threshold=threshold, blanks=blanks, paths=8, gate=True)
    for pid, model, score, threshold, blanks in (
        ("hey_robot", "zhen-c16-int8", 3.0, 0.05, 0), ("hey_computer", "giga-int8", 3.0, 0.05, 1),
        ("hey_jarvis", "zhen-c16-int8", 5.0, 0.01, 0), ("okay_robot", "giga-int8", 3.0, 0.05, 1))
}


def model_dir(data, name):
    return data / "x" / MODELS[name]["dir"] / MODELS[name]["dir"]


# Extra pronunciations of hey robot. The lexicon only has the first one.
ROBOT = {"ow": "HH EY1 R OW1 B AA2 T", "ah0": "HH EY1 R OW1 B AH0 T", "aa1": "HH EY1 R OW1 B AA1 T"}
PRONUNCIATIONS = {"": ["ow"], "ah0": ["ah0"], "aa1": ["aa1"], "all": ["ow", "ah0", "aa1"]}


def keyword_file(pid, family, kw=""):
    return HERE / "keywords" / f"{pid}.{family}{'.' + kw if kw else ''}.txt"


def write_keywords(data):
    (HERE / "keywords").mkdir(exist_ok=True)
    for pid, (phrase, _) in PHRASES.items():
        text = [phrase.upper()]
        giga, zhen = model_dir(data, "giga-fp32"), model_dir(data, "zhen-c16-fp32")
        for family, tokens in (
            ("giga", text2token(text, str(giga / "tokens.txt"), "bpe", str(giga / "bpe.model"))),
            ("zhen", text2token(text, str(zhen / "tokens.txt"), "phone+ppinyin", lexicon=str(zhen / "en.phone"))),
        ):
            keyword_file(pid, family).write_text(f"{' '.join(tokens[0])} @{pid.upper()}\n")


def spotter(data, config, pid, threads=1):
    m, d = MODELS[config["model"]], model_dir(data, config["model"])
    return sherpa_onnx.KeywordSpotter(
        tokens=str(d / "tokens.txt"), encoder=str(d / m["encoder"]), decoder=str(d / m["decoder"]),
        joiner=str(d / m["joiner"]), keywords_file=str(keyword_file(pid, m["family"], config.get("kw", ""))), num_threads=threads,
        max_active_paths=config["paths"], keywords_score=config["score"],
        keywords_threshold=config["threshold"], num_trailing_blanks=config["blanks"])


def rises(samples):
    """Offsets where the level rises 6 dB above the recent floor after 0.5 s without such a rise."""
    frames = samples[: len(samples) // CHUNK * CHUNK].reshape(-1, CHUNK).astype(np.float32)
    level = np.sqrt((frames**2).mean(1))
    out, last = set(), -10
    for k in range(len(level)):
        if level[k] > 2 * level[max(0, k - 30) : k + 1].min() + 3:
            if k - last > 5:
                out.add(k * CHUNK)
            last = k
    return out


def stream(kws, clips, windows=None, gate=False):
    """Feed each clip in 100 ms chunks and return the audio times of its detections.

    With windows (seconds), a clip stops at its first detection inside its window.
    With gate, the stream is replaced at every level rise and hears the last PREROLL chunks again.
    """
    restarts = [rises(c) if gate else set() for c in clips]
    streams = [kws.create_stream() for _ in clips]
    found = [[] for _ in clips]
    live = set(range(len(clips)))
    i = 0
    while live:
        for n in live:
            if i in restarts[n]:
                streams[n] = kws.create_stream()
                for j in range(max(0, i - PREROLL * CHUNK), i, CHUNK):
                    streams[n].accept_waveform(SR, clips[n][j : j + CHUNK].astype(np.float32) / 32768)
            streams[n].accept_waveform(SR, clips[n][i : i + CHUNK].astype(np.float32) / 32768)
        while ready := [n for n in live if kws.is_ready(streams[n])]:
            kws.keyword_spotter.decode_streams([streams[n] for n in ready])
            for n in ready:
                if kws.get_result(streams[n]):
                    t = min(i + CHUNK, len(clips[n])) / SR
                    if windows is None:
                        found[n].append(t)
                    elif windows[n][0] <= t <= windows[n][1]:
                        found[n].append(t)
                        live.discard(n)
                    kws.reset_stream(streams[n])
        i += CHUNK
        live = {n for n in live if i < len(clips[n]) and not (windows and i / SR > windows[n][1])}
    return found


def load(data, name):
    path = data / "audio" / name
    return np.memmap(f"{path}.pcm", np.int16, "r"), json.loads(Path(f"{path}.json").read_text())


def clip(pcm, item, n):
    """A clip with its own noise-only lead-in repeated in front, so the phrase meets every reset phase."""
    x = np.asarray(pcm[item["start"] : item["start"] + item["len"]])
    extra = int((n * 0.618034 % 1) * EXTRA_LEAD * SR)
    lead = x[: int(1.4 * SR)]
    return np.concatenate([np.resize(lead, extra), x]), extra / SR


def run_job(job):
    data, config, pid, split, kind, limit = job
    kws = spotter(data, config, pid)
    name = f"{split}-{kind}" if kind.startswith("speech") else f"{split}-{pid}-{kind}"
    pcm, items = load(data, name)
    if kind.startswith("speech"):
        # BATCH long streams, so the set is heard as continuous audio.
        samples = pcm[: limit * SR or len(pcm)]
        out = [sum(map(len, stream(kws, np.array_split(samples, BATCH), gate=config["gate"])))]
        seconds = len(samples) / SR
    else:
        if limit:
            # A share of each speaker's clips that still covers every case and noise condition.
            items = [x for n, x in enumerate(items) if (n + n // 6 if kind == "near" else n % 4 + n // 24) % limit == 0]
        order = sorted(range(len(items)), key=lambda n: items[n]["len"])
        out, seconds = [None] * len(items), sum(x["len"] for x in items) / SR
        for b in range(0, len(order), BATCH):
            group = order[b : b + BATCH]
            clips, extras = zip(*(clip(pcm, items[n], n) for n in group))
            windows = [(1.5 + e, items[n]["end"] + e + 1.5) for n, e in zip(group, extras)] if kind == "pos" else None
            for n, e, found in zip(group, extras, stream(kws, clips, windows, config["gate"])):
                if kind == "pos":
                    x = items[n]
                    out[n] = [x["case"], x["condition"], found[0] - e - x["end"] if found else None, x["speed"],
                              x["speaker"].split(":")[0]]
                else:
                    out[n] = len(found)
    return dict(config=config, pid=pid, split=split, kind=kind, limit=limit, out=out, seconds=seconds)


def key(row):
    return json.dumps([row["config"], row["pid"], row["split"], row["kind"], row["limit"]], sort_keys=True)


def run(data, plan):
    """Run every job not yet in results/jobs.jsonl and summarize each (config, phrase, split, sets) of plan."""
    path = data / "results" / "jobs.jsonl"
    path.parent.mkdir(exist_ok=True)
    rows = []
    for x in path.read_text().splitlines() if path.exists() else []:
        try:
            rows.append(json.loads(x))
        except json.JSONDecodeError:
            pass  # a row cut off by an interrupted run is computed again
    if path.exists():
        path.write_text("".join(json.dumps(r) + "\n" for r in rows))
    by = {key(r): r for r in rows}
    jobs = {}
    for config, pid, split, kinds in plan:
        for kind, limit in kinds.items():
            k = key(dict(config=config, pid=pid, split=split, kind=kind, limit=limit))
            if k not in by:
                jobs[k] = (data, config, pid, split, kind, limit)
    print(len(jobs), "jobs", flush=True)
    began = time.time()
    with mp.Pool(WORKERS) as pool, path.open("a") as f:
        for i, row in enumerate(pool.imap_unordered(run_job, jobs.values())):
            f.write(json.dumps(row) + "\n")
            f.flush()
            os.fsync(f.fileno())
            by[key(row)] = row
            if i % 10 == 9:
                print(f"  {i + 1}/{len(jobs)} after {time.time() - began:.0f} s", flush=True)
    return [summarize(c, p, {k: by[key(dict(config=c, pid=p, split=s, kind=k, limit=l))] for k, l in kinds.items()})
            for c, p, s, kinds in plan]


def miss(rows):
    return round(float(100 * np.mean([r[2] is None for r in rows])), 1) if rows else None


def summarize(config, pid, sets):
    pos = sets["pos"]["out"]
    res = dict(config, pid=pid)
    for case in CASES:
        hits = [r for r in pos if r[0] == case]
        res[f"miss_{case}"], res[f"n_{case}"] = miss(hits), len(hits)
        delays = [r[2] for r in hits if r[2] is not None]
        res[f"delay_{case}"] = [round(float(np.percentile(delays, q)), 2) for q in (50, 90, 95, 99)] if delays else None
        for cond in CONDITIONS:
            sel = [r for r in hits if r[1] == cond]
            res[f"miss_{case}_{cond}"], res[f"n_{case}_{cond}"] = miss(sel), len(sel)
    res["miss_normal"] = miss([r for r in pos if r[0] != "pause" and r[1] in NORMAL])
    res["miss"] = round(float(np.mean([res[f"miss_{c}"] for c in CASES])), 1)
    res["miss_speed"] = {s: miss([r for r in pos if r[3] == s]) for s in sorted({r[3] for r in pos})}
    res["miss_voice"] = {v: miss([r for r in pos if r[4] == v]) for v in sorted({r[4] for r in pos})}
    speech = [sets[k] for k in ("speech", "speechnoisy")]
    for k in ("speech", "speechnoisy"):
        res[f"count_{k}"], res[f"hours_{k}"] = sets[k]["out"][0], sets[k]["seconds"] / 3600
    res["fa"] = round(sum(r["out"][0] for r in speech) / (sum(r["seconds"] for r in speech) / 3600), 1)
    res["near"] = round(float(100 * np.mean([n > 0 for n in sets["near"]["out"]])), 1)
    return res


def select(results):
    """Lowest miss rate in normal use within the false wake budget; ties go to the overall miss rate."""
    ok = [r for r in results if r["fa"] <= FA_BUDGET] or [min(results, key=lambda r: r["fa"])]
    return min(ok, key=lambda r: (r["miss_normal"], r["miss"], r["fa"]))


def settings(row):
    return {k: row[k] for k in ("model", "score", "threshold", "blanks", "paths", "gate", "kw") if k in row}


def line(r):
    return (f"{r['pid']:12} {r['model']:13} score={r['score']:<3} thr={r['threshold']:<4} blanks={r['blanks']} "
            f"paths={r['paths']} gate={int(r['gate'])}{' kw=' + r['kw'] if r.get('kw') else ''} | miss alone {r['miss_alone']:5.1f} onebreath {r['miss_onebreath']:5.1f} "
            f"pause {r['miss_pause']:5.1f} | delay1b p50/90/95/99 {r['delay_onebreath']} | "
            f"fa/h {r['fa']:5.1f} near% {r['near']:5.1f}")


def save(name, results):
    out = HERE / "results"
    out.mkdir(exist_ok=True)
    (out / f"{name}.json").write_text("[\n" + ",\n".join(json.dumps(r) for r in results) + "\n]\n")
    text = "".join(f"{r.get('name', ''):22} {line(r)}\n" for r in results)
    (out / f"{name}.txt").write_text(text)
    print(text, flush=True)


def stage_phase(data):
    """Clean tune clips of one phrase, with the lead-in set to an exact length."""
    pcm, items = load(data, "tune-hey_robot-pos")
    items = [x for x in items if x["condition"] == "clean"][:48]
    rng = np.random.default_rng(0)
    out = []
    for model in ("giga-fp32", "zhen-c16-fp32"):
        kws = spotter(data, dict(model=model, score=2.0, threshold=0.1, blanks=1, paths=4), "hey_robot")
        for gate in (False, True):
            for lead in (0.9, 1.4, 1.5, 1.6, 3.0):
                extra = int((lead - 1.5) * SR)
                clips = []
                for x in items:
                    audio = pcm[x["start"] : x["start"] + x["len"]]
                    quiet = (rng.standard_normal(max(extra, 0)) * 7).astype(np.int16)
                    clips.append(np.concatenate([quiet, audio[max(-extra, 0) :]]))
                found = stream(kws, clips, [(lead, x["end"] + extra / SR + 1.5) for x in items], gate)
                out.append(f"{model:14} gate={int(gate)} lead-in {lead:.1f} s: detected {sum(map(bool, found))}/{len(items)}")
                print(out[-1], flush=True)
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / "phase.txt").write_text("\n".join(out) + "\n")


def stage_app(data):
    """The 48 clean "hey robot" tune clips at 8 lead-ins, with the settings the app runs today."""
    pcm, items = load(data, "tune-hey_robot-pos")
    items = [x for x in items if x["condition"] == "clean"][:48]
    rng = np.random.default_rng(0)
    out = []
    for gate in (False, True):
        kws = spotter(data, APP_TODAY, "hey_robot")
        hits = []
        for k in range(8):
            lead = 1.5 + 0.2 * k
            extra = int(round((lead - 1.5) * SR))
            clips = [np.concatenate([(rng.standard_normal(extra) * 7).astype(np.int16),
                                     pcm[x["start"] : x["start"] + x["len"]]]) for x in items]
            found = stream(kws, clips, [(lead, x["end"] + extra / SR + 1.5) for x in items], gate)
            hits.append(sum(map(bool, found)))
        out.append(f"gate={int(gate)}: detected {sum(hits)}/{8 * len(items)}, per lead-in {hits}")
        print(out[-1], flush=True)
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / "app.txt").write_text("\n".join(out) + "\n")


def stage_tune(data):
    """A short list, narrowed per phrase: model and gate, then sensitivity, then one change at a time."""
    rows = []

    def add(plan):
        rows.extend(run(data, [(c, p, "tune", TUNE) for c, p in plan]))
        save("tune", rows)

    def best(pid):
        return settings(select([r for r in rows if r["pid"] == pid]))

    start = dict(score=3.0, threshold=0.05, blanks=1, paths=4)
    add([(dict(start, model=m, gate=g), p) for g in (True, False) for m in ("giga-fp32", "zhen-c16-fp32")
         for p in PHRASES])
    add([(dict(start, model="zhen-c8-fp32", gate=True), p) for p in PHRASES])
    add([(dict(best(p), score=s, threshold=t), p) for s, t in ((2.0, 0.1), (5.0, 0.05)) for p in PHRASES])
    add([(dict(best(p), **change), p) for change in (dict(blanks=0), dict(blanks=2), dict(paths=8)) for p in PHRASES])


def extend(data, tune):
    """Make the best gated setting of each phrase more sensitive until false wakes or misses stop it."""
    start = {p: settings(select([r for r in tune if r["pid"] == p and r["gate"]])) for p in PHRASES}
    found = {p: [] for p in PHRASES}
    live = list(PHRASES)
    for step in [None, *EXTENSION]:
        configs = [dict(start[p], **({} if step is None else dict(score=step[0], threshold=step[1]))) for p in live]
        new = run(data, [(c, p, "tune", EXTEND) for c, p in zip(configs, live)])
        for p, row in zip(list(live), new):
            if found[p] and (row["fa"] > FA_BUDGET or row["miss"] >= min(r["miss"] for r in found[p])):
                live.remove(p)
            found[p].append(row)
        save("sense", [r for rows in found.values() for r in rows])
        if not live:
            break
    return found


def stage_test(data):
    # Cached jobs make this quick; it also adds summary fields that an older tune.json lacks.
    stage_tune(data)
    tune = json.loads((HERE / "results" / "tune.json").read_text())
    extended = extend(data, tune)
    named = {}
    for pid in PHRASES:
        rows = [r for r in tune if r["pid"] == pid]
        gated = [r for r in rows if r["gate"]]
        best = settings(select(extended[pid]))
        other = [r for r in gated if MODELS[r["model"]]["family"] != MODELS[best["model"]]["family"]]
        named[pid] = {"recommended": best,
                      "same, gate off": dict(best, gate=False),
                      "same, blanks 0": dict(best, blanks=0),
                      "same, blanks 1": dict(best, blanks=1),
                      "same, blanks 2": dict(best, blanks=2),
                      "same, int8": dict(best, model=best["model"].replace("fp32", "int8")),
                      "other family, tuned": settings(select(other)),
                      "app today": APP_TODAY,
                      "app today, gate on": dict(APP_TODAY, gate=True)}
    names = list(named[next(iter(PHRASES))])
    # The rows the recommendation needs run first.
    for at, name in enumerate(["same, int8", "app today", "app today, gate on", "same, blanks 0"], 1):
        names.insert(at, names.pop(names.index(name)))
    # int8 is what the app ships, so it is scored on the same clips as the recommendation.
    entries = [(name, pid, named[pid][name],
                TEST if name == "same, int8" or named[pid][name] == named[pid]["recommended"] else COMPARE)
               for name in names for pid in PHRASES]
    results = []
    for name in names:
        group = [e for e in entries if e[0] == name]
        results += [dict(r, name=name) for r in run(data, [(c, p, "test", s) for _, p, c, s in group])]
        save("test", sorted(results, key=lambda r: r["pid"]))


def stage_paths(data):
    """4, 8 and 16 active paths for each recommendation. The choice is made on the tune set."""
    results = json.loads((HERE / "results" / "test.json").read_text())
    recommended = {r["pid"]: settings(r) for r in results if r["name"] == "recommended"}
    variants = [dict(recommended[p], paths=n) for n in (4, 8, 16) for p in PHRASES]
    tune = run(data, [(c, p, "tune", EXTEND) for c, p in zip(variants, list(PHRASES) * 3)])
    save("paths", tune)
    plan = []
    for pid, config in recommended.items():
        chosen = settings(select([r for r in tune if r["pid"] == pid]))
        for n in (4, 8):
            if n != config["paths"]:
                plan.append((f"same, paths {n}", pid, dict(config, paths=n), COMPARE))
        if chosen["paths"] == 16 and config["paths"] != 16:
            plan.append(("paths 16", pid, chosen, TEST))
            plan.append(("paths 16, int8", pid, dict(chosen, model=chosen["model"].replace("fp32", "int8")), TEST))
    # The app already ships the gigaspeech model as int8.
    config = dict(recommended["hey_computer"], model="giga-int8")
    plan.append(("giga int8", "hey_computer", config, TEST))
    rows = run(data, [(c, p, "test", sets) for _, p, c, sets in plan])
    results += [dict(r, name=name) for r, (name, *_) in zip(rows, plan)]
    save("test", sorted(results, key=lambda r: r["pid"]))


def commands(data, split, pid):
    """The command spoken in each positive clip, by replaying the generator's random draws.

    The replayed lead-in noise is compared with the stored clip, so a wrong replay fails.
    """
    libri = sorted((data / "x" / ("dev-clean" if split == "tune" else "test-clean")).rglob("*.flac"))
    order = np.random.default_rng(2).permutation(len(libri))
    babble = Babble([libri[i] for i in order[::2]])
    rng = np.random.default_rng([3, len(split), list(PHRASES).index(pid)])
    pcm, items = load(data, f"{split}-{pid}-pos")
    near = load(data, f"{split}-{pid}-near")[1]
    speakers = len(items) // len({(x["case"], x["speaker"], x["condition"]) for x in items if x["speaker"] == items[0]["speaker"]})
    per_case = len(items) // speakers // len(CASES)
    negatives = len(near) // speakers

    def draw(item):
        speech = np.ones(item["len"] - int(3.5 * SR), np.float32)
        return mix(speech, item["condition"], babble, rng)

    out, n = [], 0
    for i in range(speakers):
        for case in CASES:
            command = COMMANDS[rng.integers(len(COMMANDS))]
            if case == "pause":
                rng.uniform(0.3, 1.0)
            for _ in range(per_case):
                x = items[n]
                # FFT rounding in the far condition can move a sample by one step.
                stored = pcm[x["start"] : x["start"] + SR].astype(int)
                assert np.abs(draw(x)[:SR] - stored).max() <= 2, "replay differs"
                out.append(command)
                n += 1
        for j in range(negatives):
            x = near[i * negatives + j]
            draw(dict(x, condition=CONDITIONS[(i + j) % 8]))
    return out


def misses(data, split, config, pos_limit=0):
    """Break down the clean one-breath misses of a hey_robot setting whose clips are already scored."""
    rows = [json.loads(x) for x in (data / "results" / "jobs.jsonl").read_text().splitlines()]
    by = {key(r): r for r in rows}

    def scored(c):
        return by.get(key(dict(config=c, pid="hey_robot", split=split, kind="pos", limit=pos_limit)))

    pcm, items = load(data, f"{split}-hey_robot-pos")
    said = commands(data, split, "hey_robot")
    out = scored(config)["out"]
    clean = [n for n, x in enumerate(items) if x["case"] == "onebreath" and x["condition"] == "clean"]
    missed = [n for n in clean if out[n][2] is None]
    lines = [f"{split}: {len(missed)} of {len(clean)} clean one-breath clips missed"]

    def table(label, value):
        total, bad = {}, {}
        for n in clean:
            total[value(n)] = total.get(value(n), 0) + 1
            bad[value(n)] = bad.get(value(n), 0) + (n in missed)
        lines.append(f"  by {label}: " + ", ".join(f"{k} {bad[k]}/{total[k]}" for k in sorted(total)))

    table("voice set", lambda n: items[n]["speaker"].split(":")[0])
    table("speed", lambda n: items[n]["speed"])
    table("first command word", lambda n: said[n].split()[0])
    kws = spotter(data, config, "hey_robot")
    clips, extras = zip(*(clip(pcm, items[n], n) for n in missed)) if missed else ((), ())
    found = stream(kws, clips, gate=config["gate"]) if missed else []
    outside = [round(t[0] - e - items[n]["end"], 2) for n, e, t in zip(missed, extras, found) if t]
    lines.append(f"  no detection anywhere in the clip: {len(missed) - len(outside)}; "
                 f"detected outside the window: {len(outside)} (seconds after the phrase end: {outside})")
    other = scored(dict(config, blanks=0))
    if other:
        gained = sum(other["out"][n][2] is not None for n in missed)
        lost = sum(other["out"][n][2] is None for n in clean if n not in missed)
        lines.append(f"  blanks 0 instead of {config['blanks']}: detects {gained} of these misses and misses {lost} others")
    return lines


def pick(results):
    """Fewest misses in normal use within the budget; within 2 points, the fewest false wakes."""
    ok = [r for r in results if r["fa"] <= FA_BUDGET] or [min(results, key=lambda r: r["fa"])]
    best = min(r["miss_normal"] for r in ok)
    return min([r for r in ok if r["miss_normal"] <= best + 2], key=lambda r: (r["fa"], r["miss_normal"], r["miss"]))


def stage_pron(data):
    for name, chosen in PRONUNCIATIONS.items():
        if name:
            keyword_file("hey_robot", "zhen", name).write_text("".join(f"{ROBOT[k]} @HEY_ROBOT\n" for k in chosen))
    start = dict(model="zhen-c16-fp32", score=3.0, threshold=0.05, blanks=1, paths=8, gate=True)

    def diagnose(split, config):
        lines = misses(data, split, config)
        print("\n".join(lines), flush=True)
        with (HERE / "results" / "misses.txt").open("a") as f:
            f.write("\n".join(lines) + "\n")

    (HERE / "results" / "misses.txt").unlink(missing_ok=True)
    diagnose("test", start)

    def tune(configs):
        return run(data, [(c, "hey_robot", "tune", TUNE_FULL) for c in configs])

    words = tune([dict(start, kw=name) if name else start for name in PRONUNCIATIONS])
    save("pron", words)
    diagnose("tune", start)
    kw = settings(pick(words))
    rows = words + tune([dict(kw, blanks=0), dict(kw, blanks=0, paths=16)])
    save("pron", rows)
    eight = settings(pick([r for r in rows if r["paths"] == 8]))
    rows += tune([dict(eight, score=s, threshold=t) for s, t in ((4.0, 0.05), (4.0, 0.03))])
    save("pron", rows)
    # The best setting at each path count, so their trade-off can be stated.
    chosen = [settings(pick([r for r in rows if r["paths"] == n])) for n in (8, 16)]
    plan = [(dict(c, model=m), "hey_robot") for c in chosen for m in ("zhen-c16-fp32", "zhen-c16-int8")]
    plan += [(SHIPPED[p], p) for p in ("hey_robot", "hey_jarvis")]
    # Reported, not chosen: the shipped keyword line at 16 paths.
    plan.append((dict(SHIPPED["hey_robot"], paths=16), "hey_robot"))
    final = run(data, [(c, p, "test", TEST) for c, p in plan])
    save("pron", [dict(r, name="tune") for r in rows] + [dict(r, name="test") for r in final])


def stage_cost(data):
    """CPU seconds per second of audio, one process and one thread, including the gate's restarts."""
    speech, noisy = load(data, "test-speech")[0], load(data, "test-speechnoisy")[0]
    samples = np.concatenate([speech[: 60 * SR], noisy[: 60 * SR]])
    results = json.loads((HERE / "results" / "test.json").read_text())
    models = sorted({r["model"].split("-fp32")[0].split("-int8")[0] for r in results if r["name"] == "recommended"})
    configs = [("app before", "hey_robot", APP_TODAY)] + [("shipped", p, c) for p, c in SHIPPED.items()]
    configs += [("", "hey_robot", dict(SHIPPED["hey_robot"], model=f"{m}-{kind}", paths=n))
                for m in models for kind in ("int8", "fp32") for n in (4, 8, 16)]
    spotters = [spotter(data, c, p) for _, p, c in configs]
    cpu, loads = [[] for _ in configs], []
    # Rounds interleave the configurations, so a change in machine load affects all of them.
    for _ in range(3):
        for n, ((_, _, config), kws) in enumerate(zip(configs, spotters)):
            loads.append(float(Path("/proc/loadavg").read_text().split()[0]))
            began = time.process_time()
            stream(kws, [samples], gate=config["gate"])
            cpu[n].append((time.process_time() - began) / (len(samples) / SR))
    ratios = [np.median(np.array(x) / np.array(cpu[0])) for x in cpu]
    out = [f"one-minute load {min(loads):.0f} to {max(loads):.0f}"]
    for (name, pid, c), x, ratio in zip(configs, cpu, ratios):
        out.append(f"{name:10} {pid:12} {c['model']:14} score={c['score']} thr={c['threshold']} blanks={c['blanks']} "
                   f"paths={c['paths']:<2} gate={int(c['gate'])} cpu {np.median(x):.4f} s per s of audio, "
                   f"{ratio:.2f} x app before")
    (HERE / "results" / "cost.txt").write_text("\n".join(out) + "\n")
    print("\n".join(out))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("stage", choices=["keywords", "app", "phase", "tune", "test", "paths", "pron", "cost"])
    parser.add_argument("--data", type=Path, default=HERE / "data")
    args = parser.parse_args()
    {"keywords": write_keywords, "app": stage_app, "phase": stage_phase, "tune": stage_tune, "test": stage_test, "paths": stage_paths, "pron": stage_pron, "cost": stage_cost}[args.stage](
        args.data.resolve())
