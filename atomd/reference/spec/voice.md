# Voice

A plugin turns audio into text and text into speech with the speech
services the user set up once in Settings → Voice, and listens through the microphone with
the system's recognizer ([docs/voice.md](voice.md)). It never
sees a key or a provider's address, and audio passes by files of its own
folder, never through JS.

- A model is named `<service>/<model>` as in Settings → Voice, where a
  model marked **Speech to text** (`stt`) transcribes and one marked
  **Text to speech** (`tts`) speaks; `system/default` is the platform's recognizer,
  which listens. `atomd.voice.listModels` lists them. A call without `model`
  takes the user's default (Settings → Voice), else the first that can; give the user the choice with a setting of
  `type: "model"` (`caps: ["stt"]`) and pass its value.
- Errors begin with their code: `ERR_NO_MODEL` (none set up, or not that
  one), `ERR_UNSUPPORTED` (the model can't do it, or not on this device),
  `ERR_MIC_DENIED`, `ERR_MIC_BUSY`, `ERR_CANCELLED`, `ERR_PROVIDER` (with
  what the provider said), `ERR_INPUT`.
- A plugin that stops has its session ended and its speech stopped.
- `record` records for long, the microphone, other apps' sound
  (`system`) or both, with its text as it goes and the audio kept in its
  folder (docs/voice.md, Recording). atomd asks the user before a plugin
  first records other apps, and shows that it records while it does.
- `both` is kept as one mix and recognized per side: each segment and
  partial says `from`, `mic` (the user) or `system` (the others in a
  call), the segments in time order by `startMs`. Without headphones the
  microphone also hears the others: a `mic` segment comes about 2 s
  late, and is left out when it mostly repeats what the others said
  then. A partial isn't checked so.
- **Speakers.** A model that tells voices apart gives each segment its
  `speaker`: a label of its own (`A`, `0`), the same for the same voice
  within one recording or one file, and nothing more: name them yourself
  (`说话人 1`), let the user put a name. As it is spoken few models do, and
  a label may be wrong; the whole file read again afterwards
  (`voice.transcribe` with `speakers: true`) is surer. That takes the
  user's transcribing model when it can, else the first that can
  (`speakers` in `voice.listModels`); without one it fails with
  `ERR_NO_MODEL` and nothing is sent. Labels of two calls have nothing to
  do with each other.

```ts
import { voice, recording } from "atomd";

const mic = await voice.listen({ lang: "zh-CN" });
mic.onPartial((text) => renderDraft(text));
const { text } = await mic.stop();

// A meeting: the user and the other apps' sound, written down as it goes.
const rec = await recording.start({ source: "both", lang: "zh-CN" });
rec.onFinal((segment) => appendLine(segment.from === "mic" ? "我" : segment.speaker, segment.text));
const { audio } = await rec.stop({ to: "meetings/2026-12-09.m4a" });

const { segments } = await voice.transcribe({ path: "Meeting.assets/rec.m4a" }, { speakers: true });
const speech = await voice.speak("Done."); await speech.done;
```

Declare the calls (`"atomd.voice.*"`). Transcribing and speaking send the
audio or text to the user's provider: say so in the plugin's description.
