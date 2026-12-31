# Robot Brain

Robot Brain is an app that turns a phone into the brain of a small robot. You say "hey robot" and a
command, and the phone answers aloud, using the AI services that you connect to it.

## What it can do

- Listen for a wake word on the phone itself. You can say the wake word and the command in one
  breath.
- Answer by voice. You can also type to it on the **Chat** screen.
- Keep listening for a short time after an answer, so that you can reply without the wake word.
- Show a face in **Bot mode**: two eyes with expressions, in a color you choose. They fall asleep
  when nothing happens.
- React to sudden noises and to people talking nearby.
- Know the date and time, from the phone's clock.
- Take a photo with the phone's camera when it needs to see something.
- Move and turn. There is no robot body yet, so movement is only simulated.
- Do tasks with several steps, up to 40 steps and 10 minutes for one command.
- Remember facts that you tell it.
- Tell the weather, set timers and reminders, look things up on Wikipedia and roll dice.
- Call web addresses that you set up as tools, for example to control something in your home.

## Get started

### 1. Install the app

There is no ready-made download. Someone has to build the Android app file (APK) on a computer, as
described in [app/README.md](app/README.md#android-apk). Copy the APK to the phone and open it.
Android asks you to allow installing from that source.

### 2. Connect a provider

A provider is a service that runs the AI models. The app asks for one when you first start it. It
needs:

- a **language model**, which writes the answers, and
- **speech to text**, which turns your voice into text. Without it you can only type.

The phone's own voice reads the answers aloud. You can choose another voice later.

| Provider | What it can be used for | How you connect |
| --- | --- | --- |
| OpenRouter | Language model, speech to text, text to speech with models that return WAV audio | Sign in |
| Groq | Language model, speech to text, text to speech | API key |
| OpenAI | Language model, speech to text, text to speech | API key |
| Anthropic | Language model | API key |
| Google Gemini | Language model | API key |
| ElevenLabs | Text to speech | API key |
| Deepgram | Text to speech | API key |
| Home server (Ollama) | A model on your own computer | Enter its address |
| Custom gateway | Any server with a compatible interface | Enter address and key |

An API key is a long password that the provider gives you. For providers with a key, the app opens
the provider's key page. Create a key there, copy it and close the page. The app reads it from the
clipboard and, when the key works, empties the clipboard. You can also enter everything by hand.
Providers may charge for use.

After that, choose the models and press **Go to Bot mode**.

### 3. Say "hey robot"

Allow the microphone. In Bot mode or Chat, say "hey robot, what can you do?". The phone vibrates
when it hears the wake word.

- Say "hey robot" again, or tap the screen in Bot mode, to stop what it is doing.
- Tell it in your own words to stop or be quiet, and it ends the conversation.
- Hold the screen to leave Bot mode.

## Screens

- **Lab** is the start screen after setup. It tests the wake word and sends nothing to any
  provider. You can start and stop listening, play the last recording, and count missed and false
  wakes. It also shows the sound level, the usual level of the room and the last noise.
- **Bot mode** shows the eyes, as described below.
- **Chat** shows the conversation as text. **Stop** ends the current action. **Forget
  conversation** clears the conversation, but not the saved facts.
- **Settings** is described below.

## The face in Bot mode

The eyes look forward from the middle of the screen and blink, with small glances to the side. When
nothing is going on, they sometimes show a quiet expression of their own, such as a yawn or a bored
look.

While it is awake and alone, it also plays short shows, for about a tenth of that time. The first
comes after about two minutes. There are nine: ping pong, a fly, peeking in from the edges, running
around the edges, bouncing like a screen saver, a sneeze, juggling, staring and being dizzy. With
**Fall asleep after** set to 1 minute, it falls asleep before the first one.

To spare the screen, colors are drawn softer than their names, the face drifts very slowly, and the
eyes fade after a minute without activity.

## Reactions to sounds

In Bot mode, while the robot is not busy:

- A sudden noise causes a glance.
- A loud noise causes a startled and then a questioning face. It also wakes a sleeping robot, which
  falls asleep again after 25 seconds if nothing else happens.
- People talking nearby make it curious, and can wake it. It does not join in.

A noise is a sudden rise of 12 dB above the usual level of the room. A loud noise rises at least
22 dB and reaches a level of at least -30 dBFS (decibels relative to the loudest sound that
can be recorded). The robot notices at most one noise in 20
seconds. People count as talking nearby after about 12 seconds of speech within 30 seconds.

With **Face and voice**, the robot sometimes says "What was that?" or "Did you hear that?". All of
these have to be true:

- The noise is loud, and no speech is heard with it or in the 1.5 seconds after it starts.
- The 10 minutes before it were quiet: the robot noticed no noise and did nothing, and there was at
  most a little talking (less than 3 seconds of speech within 30 seconds).
- The time is between 08:00 and 22:00.
- The robot has not said one of these lines in the last 30 minutes.

Even then it speaks only about one time in three.

## Ready-made tools

These work without any setup, except that the weather needs your home place. All are on at first.
The language model has to support tools.

| Tool | What to say, for example | Good to know |
| --- | --- | --- |
| Weather | "Hey robot, will it rain tomorrow?" | Today and the next three days. |
| Timers and reminders | "Hey robot, remind me in ten minutes to check the oven." | Rings three times, then speaks. |
| Look things up | "Hey robot, look up the Eiffel Tower." | A short summary from Wikipedia. |
| Dice and coin | "Hey robot, flip a coin." | Also rolls dice and picks from your list. |

**Home place:** open **Settings**, and under **Tools** and **Weather** type a few letters of your town
and tap it. Without it, name the town when you ask. The app does not read the phone's location.

**Timers** ring only while the app is open on the screen. A missed one is announced when you open the
app again, with its time. To stop the ringing, tap the screen in Bot mode, press **Stop** in Chat, or
say the wake word in either.

## Settings

### Providers

**Add provider** adds one. Press the name of a provider to change or delete it.

| Setting | What it does | Default |
| --- | --- | --- |
| Name | The name shown in the app. | Set by the provider you pick |
| Schema | The kind of interface the server has: OpenAI, Anthropic, ElevenLabs or Deepgram. | OpenAI |
| Base URL | The address of the server. | Set by the provider you pick |
| API key | The key for the server. Leave it empty if none is needed. | Empty |

**Test connection** checks the address and key.

### Language model

| Setting | What it does | Default |
| --- | --- | --- |
| Provider | The provider that writes the answers. | None |
| Model | The model to use. | Empty; `claude-opus-5-6` for Anthropic |
| Effort | How much the model thinks before it answers. Many servers reject it. | Not sent; `low` for Anthropic |
| Maximum reply tokens | The longest answer the model may write. | 1024; 4096 for Anthropic |

### Speech to text

| Setting | What it does | Default |
| --- | --- | --- |
| Provider | The provider that turns your voice into text. | None |
| Model | The model to use. | Empty |
| Language | The language you speak, such as `en`. | Empty |

### Text to speech

| Setting | What it does | Default |
| --- | --- | --- |
| Provider | Who reads the answers aloud. | Device voice (the phone's own) |
| Device voice | Which of the phone's voices to use. | Empty (the phone's default voice) |
| Model | The speech model of the chosen provider. Deepgram has no such field. | Empty; `eleven_flash_v2_5` for ElevenLabs |
| Voice | The voice of the chosen provider. | Empty; `aura-2-thalia-en` for Deepgram; the first listed voice for Groq's speech models |
| Let Deepgram use my texts to improve its models | Allows Deepgram to do that. Shown for Deepgram only. | Off |

The phone's voice is used until model and voice are set, and when the provider's speech fails. For
Groq, **Open the model terms** opens the page where an administrator may have to accept the terms
once.

### Memory

| Setting | What it does | Default |
| --- | --- | --- |
| Memory | Saves facts that you tell the robot, and the conversation, also after a restart. When off, nothing new is saved and nothing saved is sent. | On |

This page also lists the saved facts. You can delete one or all of them. Turning memory off does not
delete them.

### Behavior

| Setting | What it does | Default |
| --- | --- | --- |
| Instructions for the model (Personality) | Describes how the robot should talk and act. | "You are a friendly small robot. Answer briefly, in words that sound natural aloud." |
| Ignore recordings without the wake phrase | Drops a recording if the text from speech to text does not contain the wake word. | On |
| Keep listening after a reply | How long you can answer without the wake word: Off, 5, 10, 20 or 30 seconds. | 10 s |

### Tools

| Setting | What it does | Default |
| --- | --- | --- |
| Weather | Says the weather now and for the next days. | On |
| Home place | The town used when you name none. Shown under Weather. | Not chosen |
| By country, °C, km/h or °F, mph | The units of the weather. | By country |
| Timers and reminders | Rings and speaks at the time you ask, while the app is open. | On |
| Look things up | Reads a short summary from Wikipedia. | On |
| Dice and coin | Rolls dice, flips a coin or picks from your list. | On |

### Its body

| Setting | What it does | Default |
| --- | --- | --- |
| Drive | Moves forwards and backwards (simulated). | On |
| Turn | Turns on the spot (simulated). | On |
| Stop | Stops moving when you ask. | On |
| Look | Takes a photo to see what is in front of it. This needs a model that can see images. | On |

### Advanced: HTTP tools

Press **Advanced** to see them. An HTTP tool is a web address that the robot may call. **Add tool**
adds one. Setting one up needs some technical knowledge.

| Setting | What it does | Default |
| --- | --- | --- |
| Name | The name of the tool: letters, digits, `_` and `-`. | Empty |
| Description for the model | Tells the model when to use the tool. | Empty |
| Parameters (JSON schema) | Describes the values the model has to fill in. | No values |
| GET or POST | How the request is sent. | GET |
| URL | The address to call. | Empty |
| Headers | Extra lines sent with the request, such as a password. Stored securely. | Empty |

### Bot mode

| Setting | What it does | Default |
| --- | --- | --- |
| Camera | The camera used for photos, in Bot mode and in Chat: Front or Back. | Front |
| Screen brightness | Brightness in Bot mode: 5, 20, 50 or 100%. | 20% |
| Show what you said and the reply | Shows both as text under the eyes. | On |
| Eye color | Blue, Green, Yellow, Orange, Red, Pink, Purple or White, drawn in a softer shade. | Blue |
| Fall asleep after | Time without activity until the robot sleeps and the screen dims: Never, 1, 5, 15 or 30 minutes. A loud noise or talking nearby can wake it. | 5 min |
| React to sounds | Off: no reactions. Face only: the eyes react. Face and voice: the eyes react, and the robot sometimes says a short line. | Face and voice |

### Wake word

These settings are also on the Lab screen.

| Setting | What it does | Default |
| --- | --- | --- |
| Wake word | "hey robot", "hey computer", "hey jarvis" or "okay robot". | hey robot |
| Threshold | How sure the phone must be before it wakes. A lower value wakes more easily. | 0.05 |
| Score | Extra weight for the wake word while listening. A higher value wakes more easily. | 3 |
| Trailing blanks | How much of a gap the model needs after the wake word. | 0 |
| Matches tracked | How many possible readings of the sound the model follows at once. | 8 |
| Recommended values | A button that restores the values for the chosen wake word. | |
| Chime | Plays a sound when the robot wakes. The microphone records the sound too. | Off |

Waking more easily means fewer missed wake words and more false wakes. Each false wake in Bot mode
or Chat sends audio to the speech to text provider.

Choosing another wake word sets the four values to the recommended ones for it:

| Wake word | Threshold | Score | Trailing blanks | Matches tracked |
| --- | --- | --- | --- | --- |
| hey robot | 0.05 | 3 | 0 | 8 |
| hey computer | 0.05 | 3 | 1 | 8 |
| hey jarvis | 0.01 | 5 | 0 | 8 |
| okay robot | 0.05 | 3 | 1 | 16 |

## What leaves the phone

Robot Brain has no server of its own and adds no analytics or crash reporting. The phone sends data
directly to the services that you set up. Their own terms and privacy rules apply.

The phone checks for the wake word itself. Sound levels are also measured on the phone and are not
sent. This is what is sent:

| Sent to | What | When |
| --- | --- | --- |
| Speech to text provider | A recording of your voice, and the wake word as a spelling hint | After a wake word, including when it was a false wake |
| Speech to text provider | A recording of any speech the phone hears | While it keeps listening after a reply |
| Language model provider | Your words as text or what you typed, the phone's date, time and time zone with each message, the conversation, the personality, saved facts, recent exchanges, photos, and answers from your tools. Also the line it said about a noise or a timer, if your next message follows within 10 minutes | When it works out an answer |
| Text to speech provider | The text of the answer, or the line about a noise or a timer | When a provider voice is chosen |
| Open-Meteo (weather) | The name of a town, or the coordinates of a place | When you ask about the weather, and while you search for your home place |
| Wikipedia | The topic | When it looks something up |
| Your HTTP tool addresses | The values the model filled in, and your headers | When the model uses the tool |
| Each provider | Your API key | With every request to it |

- Open-Meteo and Wikipedia need no key and no account.
- A recording can start up to 2.5 seconds before the wake word, so it can contain what was said just
  before.
- The last recording stays on the phone, so that the Lab screen can play it.
- With the device voice, the text goes to the phone's speech engine. Whether that engine sends it
  anywhere depends on the engine and voice on your phone.
- A recording ends after a short silence and is at most 3 minutes long.

Settings, memory and timers are stored on the phone. API keys and tool headers are kept in the phone's
secure storage. A plain `http` address outside your home network sends data unencrypted, and the app
warns you about it.

## Known limits

- There is no robot body yet. Movement is simulated.
- There is no echo cancellation. The robot can hear its own voice or sounds from the speaker and
  react to them.
- It listens only while the app is open on the screen.
- The limits for noises have not been tested with real bangs or on a phone.
- Someone talking far away can cause a glance.
- Only Android has been built. The code has parts for iOS, which are untested.
- Most features have had little testing on a phone.
- The wake words are English.
- A language model without tool support cannot move, look, save facts or end the conversation by
  itself.

## More

- [Build and develop the app](app/README.md)
- [Moving from the phone to an own device](docs/own-device.md)
- [Roadmap](docs/roadmap.md)

## Credits

Weather data by [Open-Meteo.com](https://open-meteo.com/), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Location data based on
[GeoNames](https://www.geonames.org/). Open-Meteo without a key is for
[non-commercial use](https://open-meteo.com/en/terms) only.

## Licence

The code is under the [MIT licence](LICENSE).

The wake word models and the voice detection model are downloaded separately when the app is built
and have their own licences. According to their authors, both wake word models are under Apache 2.0
([`zh-en`](https://www.modelscope.cn/models/pkufool/icefall-kws-zipformer-zh-en-3M-2025-12-20),
[`gigaspeech`](https://www.modelscope.cn/models/pkufool/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01),
[statement for both](https://github.com/k2-fsa/sherpa-onnx/issues/3802#issuecomment-6415898531)).
The `zh-en` archive contains no licence file; a
[collaborator states](https://github.com/k2-fsa/sherpa-onnx/issues/3802#issuecomment-7663255872)
that the licence covers the whole model directory. The voice detection model, Silero VAD, is under
the [MIT licence](https://github.com/snakers4/silero-vad/blob/master/LICENSE).

If you want to use the models commercially, check the training data question yourself. The
`gigaspeech` model was trained on [GigaSpeech](https://huggingface.co/datasets/speechcolab/gigaspeech),
whose recordings are for non-commercial research and education. The dataset page says that a model's
licence is independent of the dataset's, and that such models may be eligible for a commercial
licence. No statement of the training data of the `zh-en` model was found.

A built APK contains these models and other parts, such as
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE) (Apache 2.0),
[onnxruntime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) (MIT) and
[`@siteed/sherpa-onnx.rn`](https://github.com/deeeed/audiolab/blob/main/LICENSE) (MIT). The app does
not include their licence texts yet, so add those before you pass an APK on.
