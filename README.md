# Meeting assistant

Records your meetings, writes down what is said as it goes, and keeps a
card above the meeting: what was said on one side, and beside it, part by
part, what it was about and what you could say next. [简体中文](README.zh-CN.md)

- When an app is on a call (it takes the microphone and plays sound for
  10 seconds: Tencent Meeting, Zoom, Feishu, a browser tab, any app) it
  asks whether to record; 30 seconds after the call ends it offers to
  stop. Or run **Start recording the meeting**. Apps listed in "Never ask
  about" are left alone.
- It records the meeting's sound and your microphone (macOS 14.2+; atomd
  asks once before a plugin records other apps), recognized by the
  system or the streaming model of Settings → Voice.
- What is said goes into a new note in `Meetings/`, a few lines at a time.
- A model of Settings → AI reads what was said since it last did (soon
  after the meeting starts, then every minute, sooner when much was said)
  and gives that part its card: a topic, what was said, what you could
  say, the points being discussed. Older cards fold; the newest stays
  open; **Update now** asks for one at once. What it is sent stays
  bounded however long the meeting.
- At the end (**End** on the card, or the status bar's red dot) the card
  and the note get the whole meeting: its summary, the decisions and
  action items, the follow-ups, and the audio.

It tells calls from `atomd.audio.listApps` (atomd 1.51 API, macOS 14+).
Elsewhere, start it yourself.

Not yet: who spoke; the card over a full-screen meeting on macOS.

## Develop

~~~sh
atomd plugin check --fix --json
atomd plugin test
atomd plugin build --out ./dist
~~~

Push a tag equal to the version in `manifest.json` and `nsh.json` to
release it (`.github/workflows/release.yml`).
