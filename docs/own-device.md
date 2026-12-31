# From the phone to an own device

This page describes how Robot Brain could run on an own device, such as an ESP32 with a screen.
None of it is built.

## Recommendation

### Step 1: the phone is the brain, an ESP32 is the body

The ESP32 drives the motors, reads the sensors and talks to the phone over Bluetooth Low Energy
(BLE). The phone already has the microphone, speaker, camera, screen, battery and network, and the
app already uses them.

The app defines the body as three calls, `move`, `turn` and `stop`
([`app/src/brain/types.ts`](../app/src/brain/types.ts)), and a simulation implements them now
([`app/src/device/body.ts`](../app/src/device/body.ts)). Step 1 needs:

- ESP32 firmware for the motors and sensors.
- A BLE implementation of the three calls in the app, with a BLE library and its permissions.
- A small protocol between the two, including what happens when the connection drops while the robot
  moves.

### Step 2: an own device

An ESP32 cannot run this app, which is an Android and iOS app. The brain can move to a small server
at home, for example a Raspberry Pi or a mini PC, and the ESP32 talks to that server.

- The server runs the conversation: speech to text, language model, tools, memory and text to
  speech.
- The ESP32 runs new firmware for the wake word, microphone, speaker, screen and motors.

## What can be reused

`app/src/core` (recording and wake logic) and `app/src/brain` (conversation and providers) are plain
TypeScript. No file in them imports React Native or Expo, and the two folders bundle and load in
Node.js without any outside package.

Lines of TypeScript in the app, without tests and test helpers:

| Folder or file | Lines | On a home server |
| --- | --- | --- |
| `src/brain` | 2356 | Kept |
| `src/core` | 584 | Kept in part, see below |
| `src/screens` | 1367 | Rewritten or dropped |
| `src/ui` | 1607 | Rewritten |
| `src/settings` | 695 | Partly reusable; storage is rewritten |
| `src/listener` | 548 | Rewritten |
| `src/device` | 336 | Rewritten |
| `src/assistant` | 310 | Rewritten |
| `src/defaults.ts`, `App.tsx`, `index.ts` | 150 | Rewritten |
| Total | 7953 | |

`core` and `brain` together are 2940 lines, 37% of the total. Some files elsewhere also import
nothing from React Native or Expo, such as the settings validation and the eye behavior. They are
not counted.

**Kept:** the providers, the tool loop, memory, wake phrase matching in text, and the handling of
spoken replies.

**Written new:**

- On the server: the camera, speech output, body, key storage and settings, behind the interfaces
  that `brain` already uses; the connection to the ESP32; and a way to set it up.
- On the ESP32: all firmware.

`core` expects a continuous stream of audio and a wake word detector. Where the wake word runs on
the ESP32, part of `core` moves into the firmware or is fed by messages from the ESP32.

## Hardware

Facts from Espressif's documentation:

- The [ESP32-S3](https://www.espressif.com/en/products/socs/esp32-s3) has 512 KB of SRAM on the
  chip, Bluetooth LE, and supports external flash and PSRAM. Boards differ in how much they add.
- The [ESP32-S3-BOX-3](https://github.com/espressif/esp-box/blob/master/docs/hardware_overview/esp32_s3_box_3/hardware_overview_for_box_3.md)
  is an example of a ready board: 16 MB flash, 16 MB PSRAM, a 2.4 inch 320 x 240 touch screen, two
  microphones and a speaker. Its description lists no camera.
- ESP-IDF has a common [LCD driver framework](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/lcd/index.html)
  for several kinds of display.
- Espressif's [camera driver](https://github.com/espressif/esp32-camera) supports the ESP32-S3.
- [ESP-SR](https://github.com/espressif/esp-sr) is Espressif's speech library. It includes the
  WakeNet wake word engine and echo cancellation. Its
  [licence](https://github.com/espressif/esp-sr/blob/master/LICENSE) covers use on Espressif
  products.
- [WakeNet](https://docs.espressif.com/projects/esp-sr/en/latest/wake_word_engine/README.html) runs
  on the ESP32-S3. For its "Hi ESP" model with one microphone, Espressif measured about 16 KB of
  internal RAM and 434 KB of PSRAM.
- The [list of ready wake words](https://github.com/espressif/esp-sr/blob/master/wakeword_list.md)
  includes "Hi ESP", "Alexa", "Jarvis" and "Computer". It does not include "hey robot".
- Espressif offers a [paid service for custom wake words](https://docs.espressif.com/projects/esp-sr/en/latest/wake_word_engine/ESP_Wake_Words_Customization.html).
  It also takes [requests for free models](https://github.com/espressif/esp-sr/issues/88), under
  conditions described there.

## Alternative: Android inside the robot

A small Android board or an old phone inside the robot keeps the whole app, including the eyes and
the wake words. Motors still need a controller such as an ESP32. The current build is for 64-bit ARM
(`arm64-v8a`), and the device needs a microphone, speaker, screen and, for photos, a camera.

## Unknown

- Whether a given Android board runs the app, including its wake word library.
- How well a custom "hey robot" model or a ready wake word works on a given ESP32 board.
- How well echo cancellation works with a particular speaker, microphone and enclosure.
- How audio, photos and face expressions are best sent between the ESP32 and the server, and how
  large the delay is.
- How the server and the ESP32 authenticate each other.
- Whether all of `core` and `brain` behaves correctly on a server. Their tests run with the app's
  test setup.
