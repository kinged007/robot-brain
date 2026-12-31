# Robot Brain

Expo app (Android and iOS) that listens for a wake phrase all the time. The microphone stream is
never restarted between idle, wake and capture, so "hey robot turn left" can be said in one breath.

## Setup

Requirements: Node 22 or newer, npm, `tar` with bzip2, and for builds either Android Studio
(Android SDK and Java) or a Mac with Xcode.

```bash
npm install          # also downloads the sherpa-onnx native libraries
npm run models       # downloads and verifies the two keyword models and the VAD model into assets/models
```

`npm install` runs the postinstall script of `@siteed/sherpa-onnx.rn`, which downloads
`sherpa-onnx-binaries-2.0.4.zip` from the `deeeed/audiolab` GitHub releases into the package's
`prebuilt` directory. The script does not verify a checksum. If npm blocks install scripts, run
`npm approve-scripts @siteed/sherpa-onnx.rn` and then `npm rebuild @siteed/sherpa-onnx.rn`.

The models are not committed. They are bundled into the app, so it works offline once installed.

Each wake phrase has its own keyword model and detection values: the sherpa-onnx `zh-en` model
(`assets/models/zhen`) or the `gigaspeech` model (`assets/models/gigaspeech`). The `zh-en` archive
contains no licence file, so its terms must be settled before any public release.

## Run on a phone

The app contains native code and does not run in Expo Go.

```bash
npm run android -- --device    # USB debugging enabled
npm run ios -- --device        # macOS only; needs a signing team in Xcode
```

These create a debug build that loads JavaScript from the dev server. For a test away from the
computer, add `--variant release` (Android) or `--configuration Release` (iOS). Change
`com.example.robotbrain` in `app.json` if Apple rejects the bundle identifier.

## Wake word test

1. Open the app, allow the microphone, and wait for the status `listening`.
2. Say "hey robot turn left" in one breath. The status changes to `capturing` and the phone vibrates.
3. After about a second of silence, press **Play last capture**. It must contain the whole sentence,
   starting before "hey". Listening pauses while it plays, which ends an open capture.
4. Say "hey robot", wait two or three seconds, then say a command. A capture appears `at a pause`
   while the status stays `capturing`, and is replaced by one with both parts after the command.
5. Say only "hey robot". A capture appears `at a pause`, and the status returns to `listening` after
   about 5 seconds.
   A second "hey robot" during a capture ends it and starts a new one.
6. Repeat from different distances and with noise. Press **I said it and it missed** or
   **False wake** when that happens, and adjust threshold, score, trailing blanks and matches tracked.
7. Watch `backlog`: it must stay near 0. A growing value means the phone cannot decode in real time.
8. Press **Bot mode** and repeat. Hold the screen to leave.
9. Start a phone call and hang up, and send the app to the background and back. The status must not
   show `listening` without audio, and must return to it afterwards.

## Brain and settings

The first start opens a setup: connect a provider and choose the models. OpenRouter connects with a
sign-in. For Groq, OpenAI, Anthropic and Gemini the app opens the key page, and reads the copied key
from the clipboard when you come back. Every provider can also be entered by hand.
The wake word and Lab work without it. Providers, models, personality, tools, camera, brightness and
wake settings are changed under **Settings**. **Chat** sends typed text to the brain.

The settings are stored in `config.json` in the app's document folder. API keys and HTTP tool headers
are stored only in secure storage.

Plain http is allowed for servers on the home network. The settings screens warn when a base URL uses
plain http to another address.

In Bot mode, tap to stop the current action and hold to leave. Movement is simulated, because there
is no robot body yet. Lab does not send anything to the brain.

## Development

```bash
npm run typecheck
npm run lint
npm test
```

- `src/core`: rolling buffer, capture state machine, audio pipeline and wake events, without React
  Native imports.
- `src/listener`: microphone, sherpa-onnx, persistence and feedback.
- `src/brain`: language model, speech and tool handling.
- `src/device`: camera, speech output and the simulated body.
- `src/settings`: settings validation and storage.
- `src/assistant`: connects the listener and the device layer to the brain.
- `src/screens` and `src/ui`: screens and shared components.
- `src/defaults.ts`: the wake phrases with their model, keyword lines and detection values. Saved
  settings on a phone override the values until **Recommended values** is pressed. New model file
  names also go into `scripts/fetch-models.mjs` and `src/listener/recognizer.ts`.
- `modules/recording-feedback`: iOS module that enables vibration and the chime while recording.
