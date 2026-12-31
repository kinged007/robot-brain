# Wake word benchmark

Measures how reliably and how fast sherpa-onnx 2.0.4 keyword spotting detects a wake phrase, including when a command follows with no pause.

**All voices are synthetic and all timing is from a desktop x86 CPU. These results do not show how the app performs with a real person, a phone microphone, a real room or a phone CPU.** Use them to compare settings, then confirm on the device.

## Result

**No phrase and setting reaches 5 % misses or less on all of clean, babble 10 dB and motor 10 dB.** "hey jarvis" comes closest: it passes clean and motor 10 dB and fails only babble 10 dB (6.7 % alone, 10.0 % in one breath). "hey robot" at 16 paths (7.8 % and 12.2 %) and "hey computer" (24.4 % and 28.9 %) also fail only babble 10 dB. At babble 5 dB and at 0 dB of either noise every setting fails. Far-field misses are 9 to 43 %.

Three things matter most, in this order:

1. **Restart the stream when the sound level rises (the gate).** Without it, detection depends on how much quiet precedes the phrase.
2. **Use more active paths and a more sensitive score/threshold than the library defaults** (4 paths, 1.5 / 0.25). With the values the app used before (1.5 / 0.25, 4 paths), "hey robot" misses about a third of clean clips and most noisy ones.
3. **Use 0 or 1 trailing blanks, not 2.**

## Recommended settings

All int8, gate on. Keyword lines are in `keywords/`.

| Phrase | Model | Score / threshold | Trailing blanks | Max active paths | Keyword file |
|---|---|---|---|---|---|
| hey jarvis | zh-en chunk-16 | 5.0 / 0.01 | 0 | 8 | `hey_jarvis.zhen.txt` |
| hey robot | zh-en chunk-16 | 3.0 / 0.05 | 0 | 8, or 16 (see below) | `hey_robot.zhen.txt` |
| hey computer | gigaspeech | 3.0 / 0.05 | 1 | 8 | `hey_computer.giga.txt` |
| okay robot | gigaspeech | 3.0 / 0.05 | 1 | 8 | `okay_robot.giga.txt` |

`numThreads` 1 or 2 does not change detections; this run used 1.

For "hey computer" and "okay robot", 16 paths lowered most misses further at 0.4 and 0.1 false wakes per hour (`results/test.txt`, rows `paths 16`). "hey computer" got slightly worse on clean alone (5.6 % against 1.1 %). "hey jarvis" must stay at 8: at 16 paths it had 30 false wakes per hour on the tune set.

### "hey robot": 8 or 16 paths

With 0 blanks, 16 paths lowers the mean miss rate over clean, babble 10 and motor 10 (alone and one breath) from 7.8 % to 3.9 %, and raises false wakes from 0.4 to 3.8 per hour and the near-miss phrases that wake from 28 % to 46 %. Each false wake sends a few seconds of room audio to the user's speech provider. CPU cost is about the same. The table of held-out figures below has both.

## Held-out figures

90 speakers not used for tuning, int8 models, gate on. Each miss figure per condition comes from 90 clips; the "all" column is the mean over the eight conditions (720 clips). False wakes are counted on 6.9 h of speech.

The "hey jarvis" and "hey robot" rows are in `results/pron.txt` and `results/pron.json`; "hey computer" and "okay robot" are in `results/test.txt` and `results/test.json`. The extra `hey_robot.zhen.*.txt` keyword files are only for the pronunciation comparison.

Miss rate, %:

| Setting | Case | clean | babble 10 | motor 10 | babble 5 | motor 5 | babble 0 | motor 0 | far | all |
|---|---|---|---|---|---|---|---|---|---|---|
| hey jarvis, recommended | alone | 1.1 | 6.7 | 1.1 | 27.8 | 5.6 | 57.8 | 64.4 | 20.0 | 23.1 |
| | one breath | 3.3 | 10.0 | 3.3 | 30.0 | 12.2 | 63.3 | 43.3 | 15.6 | 22.6 |
| | pause | 1.1 | 6.7 | 0.0 | 34.4 | 12.2 | 65.6 | 43.3 | 20.0 | 22.9 |
| hey robot, 8 paths | alone | 0.0 | 12.2 | 0.0 | 53.3 | 16.7 | 88.9 | 74.4 | 13.3 | 32.4 |
| | one breath | 4.4 | 22.2 | 7.8 | 53.3 | 18.9 | 82.2 | 71.1 | 20.0 | 35.0 |
| | pause | 3.3 | 20.0 | 7.8 | 53.3 | 20.0 | 90.0 | 65.6 | 25.6 | 35.7 |
| hey robot, 16 paths | alone | 0.0 | 7.8 | 0.0 | 40.0 | 4.4 | 76.7 | 66.7 | 10.0 | 25.7 |
| | one breath | 2.2 | 12.2 | 1.1 | 35.6 | 3.3 | 71.1 | 50.0 | 8.9 | 23.1 |
| | pause | 3.3 | 13.3 | 3.3 | 36.7 | 11.1 | 76.7 | 53.3 | 18.9 | 27.1 |
| hey computer, recommended | alone | 1.1 | 24.4 | 4.4 | 54.4 | 11.1 | 84.4 | 51.1 | 15.6 | 30.8 |
| | one breath | 0.0 | 28.9 | 3.3 | 50.0 | 16.7 | 90.0 | 72.2 | 16.7 | 34.7 |
| | pause | 4.4 | 18.9 | 2.2 | 56.7 | 12.2 | 91.1 | 56.7 | 16.7 | 32.4 |
| okay robot, recommended | alone | 2.2 | 31.1 | 8.9 | 57.8 | 21.1 | 90.0 | 87.8 | 30.0 | 41.1 |
| | one breath | 7.8 | 30.0 | 17.8 | 63.3 | 26.7 | 87.8 | 83.3 | 37.8 | 44.3 |
| | pause | 2.2 | 17.8 | 17.8 | 64.4 | 33.3 | 93.3 | 82.2 | 43.3 | 44.3 |

False wakes and detection delay (seconds of audio after the end of the phrase):

| Setting | False wakes per hour | Near-miss phrases that wake | One breath p50 / p90 / p95 / p99 | Alone p50 / p95 |
|---|---|---|---|---|
| hey jarvis, recommended | 7.9 (54) | 23 % | 0.45 / 0.60 / 0.65 / 1.19 | 0.38 / 0.64 |
| hey robot, 8 paths | 0.4 (3) | 28 % | 0.51 / 0.62 / 0.64 / 0.69 | 0.43 / 0.63 |
| hey robot, 16 paths | 3.8 (26) | 46 % | 0.50 / 0.62 / 0.64 / 0.67 | 0.42 / 0.63 |
| hey computer, recommended | 0.0 (0) | 17 % | 0.44 / 0.59 / 0.62 / 0.65 | 0.39 / 0.58 |
| okay robot, recommended | 0.1 (1) | 22 % | 0.57 / 0.71 / 0.74 / 0.81 | 0.50 / 0.71 |

Detection fires about half a second after the phrase, so a short command such as "stop" has often been spoken by then. The app should keep the audio from before the detection.

The near-miss column is the share of clips such as "hey Robert" or "the robot is broken" that wake, across all eight conditions. The app has to reject these from the transcript.

## Findings

### The gate

The engine resets its decoder by itself after 1.5 s of silence, on its own clock. A phrase that starts near such a reset is often lost. Clean "hey robot" clips, 48 per cell, gigaspeech fp32 (`results/phase.txt`):

| Quiet before the phrase | 0.9 s | 1.4 s | 1.5 s | 1.6 s | 3.0 s |
|---|---|---|---|---|---|
| gate off | 43 | 16 | 3 | 44 | 16 |
| gate on | 42 | 42 | 42 | 42 | 42 |

The gate, as implemented in `bench.py` (`rises`, `stream`): take the RMS of each 100 ms chunk in int16 units. A chunk is a rise if its level exceeds twice the minimum of the last 31 chunks (itself included) plus 3. If there was no rise in the previous 5 chunks, create a new stream, feed it the previous 3 chunks, then continue.

With the app's earlier settings (gigaspeech int8, 1.5 / 0.25, 1 blank, 4 paths) over 8 lead-ins of those 48 clips: 267 of 384 detected without the gate (3 of 48 at the worst lead-in), 312 of 384 with it (39 at every lead-in).

All figures in this file except those rows spread the lead-in of each clip over 3.2 s, so they average over the engine's reset phase.

### Trailing blanks

The hypothesis that required trailing blanks cause misses or delay in continuous speech **held for three of four phrases**. Held-out, fp32, clean one-breath miss % and median delay:

| Phrase | 0 blanks | 1 blank | 2 blanks |
|---|---|---|---|
| hey robot | 4.4, 0.51 s | 13.3, 0.53 s | 17.8, 0.56 s |
| hey jarvis | 2.2, 0.45 s | 5.6, 0.49 s | 10.0, 0.56 s |
| okay robot | 6.7, 0.54 s | 6.7, 0.57 s | 18.9, 0.61 s |
| hey computer | 0.0, 0.42 s | 0.0, 0.44 s | 0.0, 0.49 s |

Phrases spoken alone were barely affected.

### The app's settings before this benchmark

gigaspeech int8, 1.5 / 0.25, 1 blank, 4 paths, held-out, miss % at clean / babble 10 / motor 10:

| Phrase | Gate off, alone | Gate off, one breath | Gate on, alone | Gate on, one breath |
|---|---|---|---|---|
| hey robot | 32 / 54 / 61 | 27 / 60 / 57 | 8 / 43 / 44 | 23 / 51 / 46 |
| hey jarvis | 40 / 49 / 40 | 21 / 50 / 41 | 12 / 53 / 33 | 16 / 58 / 28 |
| hey computer | 32 / 47 / 40 | 2 / 60 / 26 | 6 / 43 / 17 | 2 / 54 / 18 |
| okay robot | 34 / 47 / 42 | 33 / 53 / 42 | 9 / 48 / 24 | 21 / 51 / 36 |

The gate alone is not enough; the model and settings account for most of the improvement.

### int8 and CPU cost

In clean, babble 10 and motor 10, int8 and fp32 miss rates are within 3.4 points of each other, in either direction. The largest difference elsewhere is "hey jarvis" alone at motor 0 dB, 42 % fp32 against 67 % int8 at 1 blank. Ship int8.

| Model files (encoder + decoder + joiner) | int8 | fp32 |
|---|---|---|
| zh-en chunk-16 | 5.4 MB | 13.1 MB |
| gigaspeech | 6.0 MB | 13.9 MB |

"int8" here means int8 encoder and joiner with the fp32 decoder. The gigaspeech archive also has an int8 decoder, which was not measured.

CPU seconds per second of audio, one thread, one-minute load 1 to 4, including the gate's restarts (`results/cost.txt`). The earlier app settings cost 0.047 s. Every recommended setting is between 0.96 and 1.04 times that, and 16 paths costs within a few percent of 8. These are ratios from a desktop CPU.

### "hey robot" pronunciation

The zh-en lexicon has only `R OW1 B AA2 T` for ROBOT. Extra keyword lines (`R OW1 B AH0 T`, `R OW1 B AA1 T`, and all three together) did **not** clearly help. Misses in normal conditions on the tune set at 1 blank, 8 paths: lexicon 8.9 %, AH0 10.6 %, AA1 42.2 %, all three 10.0 %. On the held-out set at 0 blanks and 8 paths, AH0 and the lexicon spelling were equal within a few points. There is no reason to add it, or to try the same for the other phrases.

The tune set picked the AH0 line by a margin too small to matter (fewer false wakes, 0 against 1 in 1.25 h), so the sensitivity rows in `results/pron.txt` use it. The held-out rows with the lexicon spelling are as good or better, at 8 and at 16 paths.

Several lines with one `@label` are separate paths in one prefix tree, and any of them reports that label. A line can carry its own boost (`:2.0`) and threshold (`#0.1`); lines that share leading tokens share the larger boost.

The clean one-breath misses of "hey robot" at 1 blank were all complete non-detections, not late ones, and 0 blanks recovered 8 of 12. 8 of the 12 came before a command starting with "open" (`results/misses.txt`).

### Models

- zh-en chunk-8 was tried at one setting and was not better than chunk-16.
- The encoder in the gigaspeech `-mobile` archive fails in sherpa-onnx 2.0.4 with an ONNX Runtime Reshape error, int8 and fp32, so it is not used.

## Method

- **Speech:** Piper voices `en_US-libritts_r` and `en_GB-vctk`. Tune: 60 speakers. Test: 90 other speakers. Speeds 0.8, 1.0, 1.2, 1.45.
- **Phrases:** hey robot, okay robot, hey jarvis, hey computer.
- **Cases:** phrase alone; phrase and command in one utterance; phrase, 0.3 to 1.0 s pause, command.
- **Conditions:** clean; babble (three LibriSpeech talkers) and synthetic motor hum at 10, 5 and 0 dB SNR; far (synthetic reverb of 0.5 s, 20 dB quieter, motor noise at 15 dB).
- **False wakes:** LibriSpeech (`dev-clean` for tuning, `test-clean` for testing), most of it clean, plus a part with noise or far-field processing.
- **Streaming:** 100 ms chunks. 16 streams are decoded together for speed; on 60 clips this gave the same detections as one stream.
- **Hit:** a detection from the start of the phrase until 1.5 s after its end.
- **End of phrase:** from the TTS model's per-phoneme durations. Checked on 120 clips against the last frame within 25 dB of the loudest: median difference 10 ms, 5th to 95th percentile -70 to +94 ms. With a 35 dB floor the median is -67 ms, so delays could be overstated or understated by about 0.1 s. Delay is counted to the end of the 100 ms chunk in which the detection occurs, and excludes compute and app latency.
- **Selection:** on tune speakers, the lowest miss rate in clean, babble 10 and motor 10 (alone and one breath) with at most 10 false wakes per hour. In the "hey robot" follow-up, settings within 2 points of each other were decided by fewer false wakes.

### Which numbers come from which run

A machine restart removed an earlier run. Everything in `results/` and every table here comes from the run after it, with three exceptions measured before it by the same generator and engine code: the end-of-phrase check, the batched-decoding check and the `-mobile` failure. Those three have no result file.

## Limits

- Synthetic voices only. No accents beyond the two voice sets, no real hesitation, shouting or whispering.
- Noise, motor hum and reverb are synthetic. A real robot's motors and a phone's noise suppression and gain control will differ.
- **The test set is not untouched.** It was used to compare phrases and many settings, and the "hey robot" follow-up was prompted by its misses. Expect real figures to be worse than the best rows here.
- **0 trailing blanks for "hey jarvis" at 8 paths comes from the held-out comparison.** The tune set only had it at 4 paths.
- Tune cells are small (8 to 30 clips per case and condition), so choices between close settings are uncertain.
- False wake figures come from read audiobook speech. TV, music and household conversation were not tested.
- A difference of a few points between two 90-clip cells is within chance.

## Run it

Needs `uv`, about 1 GB of downloads and 5 GB of disk in `data/` (gitignored).

```bash
cd bench/wake-word
uv sync
uv run python generate.py
export OMP_NUM_THREADS=1
uv run python bench.py keywords
uv run python bench.py app      # the earlier app settings over 8 lead-ins
uv run python bench.py phase    # gate on and off
uv run python bench.py tune
uv run python bench.py test
uv run python bench.py paths
uv run python bench.py pron     # needs the output of test
uv run python bench.py cost     # run on an idle machine
```

Run the stages in this order. Scored jobs are saved to `data/results/jobs.jsonl` as they finish, so an interrupted stage continues where it stopped. Delete that file after changing how audio is generated or scored. With 3 processes on a shared machine the whole sequence took about 7 hours; `test` is the longest.
