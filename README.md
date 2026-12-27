# Meeting assistant

Records your meetings, writes down what is said as it goes, telling
the speakers apart, and keeps a small card above the meeting
with what you could say now. [简体中文](README.zh-CN.md)

- When an app is on a call (it takes the microphone and plays sound for
  10 seconds: Tencent Meeting, Zoom, Feishu, a browser tab, any app) a
  notification and the card offer to record, without getting in the way
  of the call; once the call ends they offer to stop. Or run **Start
  recording the meeting**.
- It records the meeting's sound and your microphone (macOS 14.2+),
  each recognized on its own: your microphone is **Me**, the others are
  **Speaker 1**, **2**… by their voices, when the speech model tells them
  apart. Press a number to give it a name; the note and the summary follow.
- After the meeting its audio is read once more to put the speakers right.
  That sends the recording to a model of yours that tells speakers apart
  (Settings → Voice: 百炼 Fun-ASR, or an OpenAI-compatible `…-diarize`);
  without one, nothing is sent. A setting turns it off.
- Kept on top, the card is "now": what you could say (press one to copy
  it), the points being discussed, the parts before folded to a line,
  and the last words heard as a subtitle (press it for the whole
  transcript). Wide, the meeting runs in rows beside the model's cards.
  Scrolled up, it stays where you are until you go back to the latest.
- What you could say comes with each part of the meeting, and at once
  when the others ask something, name you, or you mark the moment.
- From the card's bar: **write a note** or **ask AI** about the meeting
  ("what SLA did they just say?"). **Mark this moment** with the card's
  button or Ctrl-Option-M from any app.
- What is said goes into a new note in `Meetings/` as it comes. At the
  end the note gets the audio, the summary, decisions, action items as
  tasks, open questions, follow-ups, the meeting's parts with their
  times, your notes and marks, and your questions with their answers.
- **Summarize this meeting again** does it over in the open file from
  its transcript, in place of the summary there: for a meeting that ended
  without one.
- Settings: the speech language, how often the card updates, a line
  about you and the names and terms of your meetings, which the model
  uses.
- If atomd ends mid-meeting, the recording is kept: the next start puts
  it in a note, writes it down and sums it up.

Calls are noticed on macOS 14+; elsewhere, start it yourself.

## Develop

~~~sh
atomd plugin check --fix --json
atomd plugin test
atomd plugin build --out ./dist
~~~

When the model reads and what it is sent is in `src/strategy.ts`,
`src/reader.ts` and `src/assist.ts`. Replay a meeting against them
([Bun](https://bun.sh)), and see each read, what it was sent and what
came of it:

~~~sh
bun evals/run.mjs                       # a made-up meeting, a model of rules
bun evals/run.mjs --url http://localhost:11434/v1 --model qwen3
bun evals/run.mjs --command "claude -p --model haiku"
bun evals/run.mjs path/to/meeting.md --url … --model …   # one of yours: the model is sent it
~~~

Push a tag equal to the version in `manifest.json` and `nsh.json` to
release it (`.github/workflows/release.yml`).
