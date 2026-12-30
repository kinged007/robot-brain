# Robot Brain

Expo app (Android and iOS) that listens for a wake phrase all the time. The microphone stream is
never restarted between idle, wake and capture, so "hey robot turn left" can be said in one breath.

## Setup

Requirements: Node 22 or newer, npm, `tar` with bzip2, and for builds either Android Studio
(Android SDK and Java) or a Mac with Xcode.

```bash
npm install          # also downloads the sherpa-onnx native libraries
npm run models       # downloads and verifies the keyword and VAD models into assets/models
```

`npm install` runs the postinstall script of `@siteed/sherpa-onnx.rn`, which downloads
`sherpa-onnx-binaries-2.0.4.zip` from the `deeeed/audiolab` GitHub releases into the package's
`prebuilt` directory. The script does not verify a checksum. If npm blocks install scripts, run
`npm approve-scripts @siteed/sherpa-onnx.rn` and then `npm rebuild @siteed/sherpa-onnx.rn`.

The models are not committed. They are bundled into the app, so it works offline once installed.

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
   **False wake** when that happens, and adjust threshold, score and trailing blanks.
7. Watch `backlog`: it must stay near 0. A growing value means the phone cannot decode in real time.
8. Press **Bot mode** and repeat. Hold the screen to leave.
9. Start a phone call and hang up, and send the app to the background and back. The status must not
   show `listening` without audio, and must return to it afterwards.

## Development

```bash
npm run typecheck
npm run lint
npm test
```

- `src/core`: rolling buffer, capture state machine and audio pipeline, without React Native imports.
- `src/listener`: microphone, sherpa-onnx, persistence and feedback.
- `src/screens`: Bot mode and Lab.
- `src/defaults.ts`: detection defaults and encoded keyword lines. Saved settings on a phone
  override the defaults. New model file names also go into `scripts/fetch-models.mjs` and
  `src/listener/recognizer.ts`.
- `modules/recording-feedback`: iOS module that enables vibration and the chime while recording.
