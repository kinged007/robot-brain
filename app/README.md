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

## Android APK

On Linux, without Android Studio:

```bash
npm ci
npm run models
./scripts/build-android.sh
```

The script prebuilds `android/`, builds a release APK for `arm64-v8a` with the JavaScript bundle
inside, and prints its path. The APK runs without a dev server and is signed with the template's
debug keystore, so it is only suitable for personal testing. Install it with
`adb install -r <apk>`, or copy it to the phone and open it.

It needs:

- JDK 21 in `~/Android/jdk` or `JAVA_HOME`.
- The Android SDK in `~/Android/Sdk` or `ANDROID_HOME`, with the packages `platforms;android-37.0`,
  `build-tools;37.0.0`, `ndk;27.1.12297006` and `cmake;3.22.1`, and `platform-tools` for `adb`.

Install both with the [command line tools](https://developer.android.com/studio#command-line-tools-only)
(unpacked to `~/Android/Sdk/cmdline-tools/latest`) and `sdkmanager`.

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
sign-in. For Groq, OpenAI, Anthropic, Gemini, ElevenLabs and Deepgram the app opens the key page, and reads the copied key
from the clipboard when you come back. Every provider can also be entered by hand.
ElevenLabs and Deepgram are for text to speech only.
The wake word and Lab work without it. Providers, models, personality, tools, camera, brightness and
wake settings are changed under **Settings**. **Chat** sends typed text to the brain.

The settings are stored in `config.json` in the app's document folder. API keys and HTTP tool headers
are stored only in secure storage.

Plain http is allowed for servers on the home network. The settings screens warn when a base URL uses
plain http to another address.

**Memory** (on by default) keeps facts that the person tells the robot and the messages of Chat
across restarts. The facts are sent to the language model provider with each conversation, and the
last exchanges with each new one. **Settings**, **Memory** lists and deletes them.

One command can take up to 40 steps and 10 minutes, so that "find the cat" can turn and look until
it is done. The wake word, a tap or leaving Bot mode stops it.

The model sets the face with tags such as `[happy]` in its reply. They are not spoken or shown.

The app works in portrait and landscape. **Show what you said and the reply** hides both texts in
Bot mode.

A recording ends after 1.2 s of silence, or after 2.5 s once more than 6 s have been spoken, and it
is at most 3 minutes long.

After a spoken reply the robot keeps listening for a set time (**Keep listening after a reply**):
speech without the wake word goes to the speech provider, and in Bot mode a slowly pulsing border in the
listening color shows. There is no
echo cancellation, so the first 0.4 s after the reply does not start a recording. Telling the robot,
in any words, to stop or be quiet makes the model call `end_conversation`, which ends this.
A model that rejects tools is used without them, so it can neither move, look nor end the
conversation by itself.

In Bot mode the eyes stay in the middle of the screen. They look ahead and blink, and now and then
glance to a side or show a quiet expression of their own, such as a yawn. While a capture is open
they are wide, in a listening color and inside a glowing border. A sudden noise makes them glance,
and a loud one startles them and wakes them. When they have been alone for a while they play short
shows that use the whole screen, about a tenth of the time, and after the time set in **Fall asleep
after** they sleep and the screen dims. To spare the screen, colors are drawn softer than they are
named, the whole face drifts very slowly, and idle eyes fade after a minute. The eye color is a
setting. The poses and the behaviour are plain TypeScript in `src/ui/eyes`.

In Bot mode, tap to stop the current action and hold to leave. A tap on a sleeping robot only wakes it. Movement is simulated, because there
is no robot body yet. Lab does not send anything to the brain.

## Date and time

Each message to the language model starts with the phone's local date, time and time zone. Chat, the captions and the saved exchanges leave it out.

## Sounds around the robot

`src/core/surroundings.ts` uses the sound level and the voice detector's result to notice sudden noises and people talking. It runs on the phone, keeps only levels in memory, and never starts a recording, a photo or a request to the language model or speech to text.

- "React to sounds" under Bot mode in Settings: Off, Face only, or Face and voice (the default).
- A noise is a rise of 12 dB above the usual level of the room, and a loud one 22 dB and at least -30 dBFS. At most one in 20 seconds.
- With Face and voice, a loud noise after 10 quiet minutes can make the robot say a short fixed line in Bot mode, with the configured voice. A server voice sends that line to its provider.
- The Lab screen shows the present level, the usual level and the last noise. Use them to check the limits on your phone.

## Tools

**Settings > Tools** switches the ready-made tools. They are on by default.

- **Weather:** Open-Meteo, without a key, free for non-commercial use under CC BY 4.0. Settings shows
  the attribution. The home place is chosen by name; the app does not ask for the location.
- **Timers and reminders:** saved in `timers.json` in the app's document folder. They ring only while
  the app is open, at any hour. A missed one is announced at the next start. A tap or the wake word
  stops the ringing.
- **Look things up:** the introduction of a Wikipedia article in the language of the question.
- **Dice and coin:** random numbers and picks, made on the phone.

- **Home Assistant:** one tool that sends a plain sentence to the assistant of your Home Assistant
  (`/api/conversation/process`). It reaches only the devices exposed to that assistant. The sign-in
  uses OAuth with PKCE (Android only), and its tokens are in secure storage. After the model has read
  text from outside (weather, Wikipedia, a photo, an HTTP tool), the app refuses home commands until
  the next command of the person. Across commands, only the prompt tells the model not to follow
  such text.

The definitions of the tools are sent with every request, about 370 tokens for all five. Your own
HTTP tools are under **Advanced**.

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
- `modules/loopback`: Android module that receives a browser sign-in callback on `127.0.0.1`. Its JVM
  tests run with `cd android && ./gradlew :loopback:testDebugUnitTest`, after a prebuild.
