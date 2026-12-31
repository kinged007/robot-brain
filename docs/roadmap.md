# Roadmap

These are ideas, not promises.

## Robot body over BLE

An ESP32 with motors and sensors, controlled by the phone. See
[own device, step 1](own-device.md#step-1-the-phone-is-the-brain-an-esp32-is-the-body).

## Easier HTTP tools

Adding a tool now means writing a JSON schema. A simpler form and ready-made examples would help.

## Connect to another agent

Let the robot pass a task to another agent, such as Hermes, and speak the result.

## ChatGPT sign-in

OpenAI is connected with an API key. Signing in with a ChatGPT account depends on whether OpenAI's
rules allow it for this app, which is not confirmed.

## Control other apps

A phone app cannot control other apps freely. It can use only what each app offers, so each one
needs its own work.

| App or service | Status |
| --- | --- |
| Spotify | Idea |
| YouTube Music | Idea |
| Apple Music | Idea |
| Alarms and timers in the phone's clock app | Idea |
| Calendar | Idea |
| Maps | Idea |
| Messages | Idea |
| Home Assistant | Planned next |

To vote for an app, add a thumbs-up to its
[GitHub issue](https://github.com/kinged007/robot-brain/issues). If there is no issue for it yet,
you can open one.

## Other

- iOS build and testing.
- Echo cancellation.
- Show the licence texts of the included parts in the app, so that an APK can be published.
- [An own device instead of a phone](own-device.md).
