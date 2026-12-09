// Meeting assistant: when an app is on a call (it takes the microphone and
// plays sound, whatever the app) it asks whether to record;
// recording (the microphone and the meeting's sound), it writes what is
// said into a note as it comes, and a card kept on top shows the model's
// summary, the points being discussed and what the user could say. At the
// end the note gets the summary, the decisions and the audio.
import {
  call,
  chatStream,
  confirm,
  createNote,
  getSettings,
  notify,
  onCommand,
  onPanelMessage,
  onSettingsChanged,
  openNote,
  postToPanels,
  process as editNote,
  record,
  t,
  audioApps,
  onAudioChanged,
  type Recording,
} from "./atomd";
import "./atomd-assets";
import { messages, needsSetup, parse } from "./src/assist";
import { Calls, listed } from "./src/calls";
import { type Ask, clock, type Head, head as blankHead, type Line, type Part, PARTS_MAX, type PartTake, type Show } from "./src/protocol";

type Settings = { ask: boolean; ignore: string; source: "both" | "system" | "mic"; model: string; every: number; folder: string };
const DEFAULTS: Settings = { ask: true, ignore: "", source: "both", model: "", every: 60, folder: "Meetings" };

let settings = DEFAULTS;
const load = async () => {
  settings = { ...DEFAULTS, ...(await getSettings<Partial<Settings>>().catch(() => ({}))) };
};
// A model chosen anew may work: try it at the next tick.
onSettingsChanged(() => void load().then(() => setHead({ setup: false })));

// ------------------------------------------------------------ the card

let head: Head = blankHead();
/** The parts the model has read, oldest first (the newest PARTS_MAX). */
let parts: Part[] = [];
/** What was said since the model last read. */
let open: Line[] = [];
let elapsedMs = 0;
let partial = "";
let nextPart = 0;

const post = (m: Show) => postToPanels(m, { view: "card" });
function setHead(change: Partial<Head>) {
  const next = { ...head, ...change };
  if (JSON.stringify(next) === JSON.stringify(head)) return;
  head = next;
  post({ kind: "head", head });
}
const putPart = (part: Part) => post({ kind: "part", part });
const putOpen = () => post({ kind: "open", open });
const tick = () => post({ kind: "tick", elapsedMs, partial });
const showAll = () => post({ kind: "all", head, parts, open, elapsedMs, partial });

/** The card, in a window of its own above the meeting when atomd may. */
async function openCard(onTop: boolean) {
  const { leaf } = (await call("atomd.workspace.openView", { view: "card", focus: !onTop })) as { leaf: string };
  if (!onTop) return;
  // No window of its own here (a phone, the web) or the user said no: the tab will do.
  await call("atomd.workspace.popOut", { leaf, onTop: true }).catch(() => {});
}

// ------------------------------------------------------------ the meeting

let rec: Recording | null = null;
let stamp = "";
/** Lines heard but not yet in the note. */
let unwritten: string[] = [];
let written = 0;
/** The whole meeting so far, as the model last put it; and its take at the end. */
let summary = "";
let ending: PartTake | null = null;
/** When the model last read, and whether it is reading now. */
let looked = 0;
let reading = false;
let flushing: ReturnType<typeof setTimeout> | null = null;
let thinking: ReturnType<typeof setInterval> | null = null;
let asking = false;
/** Started for a call it noticed: its end is noticed too. */
let auto = false;

const two = (n: number) => String(n).padStart(2, "0");
function now() {
  const d = new Date();
  return {
    date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
    time: `${two(d.getHours())}-${two(d.getMinutes())}`,
    file: `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`,
  };
}

function heardLine(text: string, endMs: number | undefined) {
  const at = clock(endMs ?? elapsedMs);
  unwritten.push(`- \`${at}\` ${text}`);
  open = [...open, { at, text }];
}

async function start(app?: string) {
  if (head.state !== "idle") return;
  if (!app) auto = false;
  askedOver = false;
  calls.begin(Date.now());
  await load();
  const at = now();
  stamp = at.file;
  const folder = settings.folder.replace(/^\/+|\/+$/g, "") || "Meetings";
  const path = `${folder}/${at.date} ${at.time} ${t("note.title")}.md`;
  unwritten = [];
  written = 0;
  summary = "";
  ending = null;
  parts = [];
  open = [];
  elapsedMs = 0;
  partial = "";
  looked = Date.now();
  head = { ...blankHead(), state: "starting", app: app ?? null };
  showAll();
  try {
    const from = app ? ` · ${app}` : "";
    await createNote(path, `# ${t("note.title")} ${at.date} ${at.time.replace("-", ":")}${from}\n\n## ${t("note.summary")}\n\n## ${t("note.transcript")}\n\n`);
    void openCard(true).catch(() => {});
    rec = await record({ source: settings.source });
  } catch (e) {
    rec = null;
    setHead({ state: "idle", error: String((e as Error).message ?? e) });
    return;
  }
  setHead({ state: "recording", note: path });
  rec.onFinal((s) => {
    const text = s.text.trim();
    if (!text) return;
    heardLine(text, s.endMs);
    // Into the note soon, a few lines at a time.
    flushing ??= setTimeout(() => {
      flushing = null;
      void flush();
    }, 2_000);
    partial = "";
    putOpen();
    tick();
  });
  rec.onPartial((p) => {
    partial = p;
    tick();
  });
  rec.onStatus((s) => {
    elapsedMs = s.elapsedMs;
    tick();
    if (head.state !== "ending") setHead({ state: s.state === "starting" ? "starting" : s.state });
  });
  // Ended not by us (the status bar's dot, the time limit, a failure): wrap up all the same.
  rec.onEnded((e) => {
    if (rec && head.state !== "ending") void finish(e.audio?.path ?? null, e.error?.message ?? null);
  });
  thinking = setInterval(() => {
    if (due(Date.now())) void think(false);
  }, TICK_MS);
}

/** What was heard, onto the end of the note. */
async function flush() {
  const path = head.note;
  if (!path || !unwritten.length) return;
  const lines = unwritten.splice(0);
  try {
    await editNote(path, (md) => {
      const body = md.replace(/\s*$/, "");
      // Under the heading a blank line; after the last line heard, none.
      const joined = body.split("\n").pop()!.startsWith("- `") ? "\n" : "\n\n";
      return body + joined + lines.join("\n") + "\n";
    });
    written += lines.length;
  } catch (e) {
    unwritten.unshift(...lines);
    setHead({ error: String((e as Error).message ?? e) });
  }
}

const TICK_MS = 5_000;
/** The first take as soon as there is this much to read, */
const FIRST_CHARS = 80;
/** and later ones early when this much is new. */
const MANY_CHARS = 1_500;

const said = (lines: Line[]) => lines.map((l) => l.text).join("\n");

/** Time for the model to read again: soon at first, then every `every`
 * seconds, sooner when much was said; not while it can't be used. */
function due(now: number) {
  const n = said(open).length;
  if (!n || reading || head.setup) return false;
  const every = Math.max(10, settings.every) * 1000;
  if (!summary) return n >= FIRST_CHARS || now - looked >= Math.min(every, 20_000);
  return n >= MANY_CHARS || now - looked >= every;
}

/** The model reads what was said since it last did, one at a time: those
 * lines become a part, its take filling in beside them as it writes. */
async function think(final: boolean) {
  if (reading || (!open.length && (!final || !summary))) return;
  reading = true;
  const lines = open;
  open = [];
  looked = Date.now();
  const part: Part = { id: ++nextPart, lines, take: null, thinking: true, final };
  parts.push(part);
  for (const gone of parts.splice(0, Math.max(0, parts.length - PARTS_MAX))) post({ kind: "drop", id: gone.id });
  setHead({ setup: false, error: null });
  putOpen();
  putPart(part);
  let text = "";
  try {
    const stream = await chatStream(messages(t("ai.language"), summary, said(lines), final), (piece) => {
      text += piece;
      part.take = parse(text, false);
      putPart(part);
    }, { model: settings.model || undefined, temperature: 0.3, maxTokens: 1200 });
    const take = parse((await stream.done).text);
    if (!take) throw new Error(t("error.answer"));
    part.take = take;
    part.thinking = false;
    summary = take.summary || summary;
    if (final) ending = take;
    putPart(part);
  } catch (e) {
    // Back as it was: its lines are new again, half an answer doesn't stay.
    parts = parts.filter((p) => p !== part);
    post({ kind: "drop", id: part.id });
    open = [...lines, ...open];
    putOpen();
    const err = e as { code?: string; message?: string };
    setHead({ setup: needsSetup(err), error: needsSetup(err) ? null : String(err.message ?? e) });
  } finally {
    reading = false;
  }
}

async function stop() {
  if (!rec || head.state === "ending" || head.state === "idle") return;
  setHead({ state: "ending" });
  let audio: string | null = null;
  let error: string | null = null;
  try {
    const done = await rec.stop({ to: `recordings/${stamp}.m4a` });
    audio = done.audio?.path ?? null;
    // Whatever the last events didn't bring.
    for (const s of done.segments.slice(written + unwritten.length)) {
      if (s.text.trim()) heardLine(s.text.trim(), s.endMs);
    }
  } catch (e) {
    error = String((e as Error).message ?? e);
  }
  await finish(audio, error);
}

/** The meeting is over: the rest into the note, its summary at the top, the audio under it. */
async function finish(audio: string | null, error: string | null) {
  rec = null;
  partial = "";
  setHead({ state: "ending" });
  tick();
  if (flushing) clearTimeout(flushing);
  if (thinking) clearInterval(thinking);
  flushing = thinking = null;
  await flush();
  while (reading) await new Promise((r) => setTimeout(r, 200));
  if (!head.setup) await think(true);
  const path = head.note;
  if (path) {
    let embed = "";
    if (audio) {
      const saved = await call("atomd.attachments.save", { note: path, name: `${stamp}.m4a`, from: audio }).catch(() => null);
      if (saved) embed = saved.markdown + "\n\n";
    }
    const last = ending ?? parts.findLast((p) => p.take)?.take ?? null;
    const points = ending?.points ?? [];
    const next = last?.suggestions ?? [];
    const top = [
      embed,
      summary ? summary + "\n\n" : "",
      points.length ? `### ${t("note.points")}\n\n${points.map((p) => "- " + p).join("\n")}\n\n` : "",
      ending && next.length ? `### ${t("note.next")}\n\n${next.map((p) => "- " + p).join("\n")}\n\n` : "",
    ].join("");
    const heading = `## ${t("note.summary")}\n`;
    await editNote(path, (md) => (md.includes(heading) ? md.replace(heading, heading + "\n" + top) : top + md)).catch(() => {});
    notify(t("done", { note: path.split("/").pop()!.replace(/\.md$/, "") }));
  }
  auto = false;
  setHead({ state: "idle", error: error ?? head.error });
}

// ------------------------------------------------------------ noticing a call

const calls = new Calls((app) => listed(settings.ignore, app));
/** The call ended: asked once whether to stop. */
let askedOver = false;

async function look(now = Date.now()) {
  if (head.state === "recording" || head.state === "paused") {
    if (auto && !askedOver && calls.over(now)) {
      askedOver = true;
      if (await confirm(t("over.title"), { message: t("over.message"), confirmLabel: t("over.stop") })) await stop();
    }
    return;
  }
  const call = calls.started(now);
  if (!call || !settings.ask || head.state !== "idle" || asking) return;
  asking = true;
  try {
    if (await confirm(t("ask.title", { app: call.name }), { message: t("ask.message"), confirmLabel: t("ask.start") })) {
      auto = true;
      await start(call.name);
    } else {
      calls.decline(call.id);
    }
  } finally {
    asking = false;
  }
}

onAudioChanged((apps) => {
  calls.see(apps, Date.now());
  void look();
});
void load().then(async () => {
  calls.see(await audioApps().catch(() => []), Date.now());
  // Time passing makes a call long enough, or over.
  setInterval(() => void look(), 2_000);
});

// ------------------------------------------------------------ the user

onPanelMessage<Ask>(({ data }) => {
  if (!data || typeof data !== "object") return;
  if ("ask" in data) return void showAll();
  switch (data.do) {
    case "start": return void start();
    case "stop": return void stop();
    case "pause": return void rec?.pause();
    case "resume": return void rec?.resume();
    case "refresh":
      setHead({ setup: false });
      return void think(false);
    case "note": if (head.note) void openNote(head.note); return;
  }
});

onCommand((id) => {
  if (id === "meeting.start") void start();
  else if (id === "meeting.stop") void stop();
  else if (id === "meeting.open-card") void openCard(head.state !== "idle");
});
