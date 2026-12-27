// Meeting assistant: when an app is on a call (it takes the microphone and
// plays sound, whatever the app) it offers to record, in a notification
// and on the card, never in the way of the call. Recording (the
// microphone and the meeting's sound, each recognized on its own so the
// user's words and the others' are told apart), it writes what is said
// into a note as it comes, and a card kept on top shows what the user
// could say now, the points being discussed, and answers the user's own
// questions. The user marks moments and writes notes as it goes. At the
// end the note gets the summary, the decisions, who does what, the parts
// of the meeting and the audio.
import {
  call, t, type Recording, ai, vault, settings, toast, commands, panel, workspace,
  recording, audio, notifications, voice,
} from "./atomd";
import "./atomd/assets";
import { type About, errorCode, errorText, messages, needsSetup, parse, question, transcript } from "./src/assist";
import { Calls, listed } from "./src/calls";
import { lineMd, meetingMd, partsMd } from "./src/note";
import {
  type Answer, ANSWERS_MAX, type Ask, blankHeard, clock, type Head, head as blankHead, type Heard, type Line, type Part,
  PARTS_MAX, type PartTake, type Past, type Show, whoOf,
} from "./src/protocol";

type Pace = "fast" | "normal" | "calm";
type Settings = {
  ask: boolean; ignore: string; source: "both" | "system" | "mic"; lang: string; model: string; pace: Pace;
  me: string; terms: string; folder: string;
};
const DEFAULTS: Settings = {
  ask: true, ignore: "", source: "both", lang: "", model: "", pace: "normal", me: "", terms: "", folder: "Meetings",
};
/** How often the card is brought up to date, by pace: seconds. */
const EVERY: Record<Pace, number> = { fast: 30, normal: 60, calm: 120 };

let prefs = DEFAULTS;
const load = async () => {
  prefs = { ...DEFAULTS, ...(await settings.get<Partial<Settings>>().catch(() => ({}))) };
};
const about = (): About => ({ me: prefs.me, terms: prefs.terms });
const folder = () => prefs.folder.replace(/^\/+|\/+$/g, "") || "Meetings";
// A model chosen anew may work: try it at the next tick.
settings.onChanged(() => void load().then(() => setHead({ setup: false })));

// ------------------------------------------------------------ the card

let head: Head = blankHead();
/** The parts the model has read, oldest first (the newest PARTS_MAX). */
let parts: Part[] = [];
/** Every part's take, for the end and the note (the card keeps fewer). */
let chapters: { from: string; to: string; take: PartTake }[] = [];
/** What was said since the model last read. */
let open: Line[] = [];
let answers: Answer[] = [];
let past: Past[] = [];
let elapsedMs = 0;
let level = 0;
let partial: Heard = blankHeard();
let nextPart = 0;
let nextAnswer = 0;

const post = (m: Show) => panel.post(m, { view: "card" });
function setHead(change: Partial<Head>) {
  const next = { ...head, ...change };
  if (JSON.stringify(next) === JSON.stringify(head)) return;
  head = next;
  post({ kind: "head", head });
}
const putPart = (part: Part) => post({ kind: "part", part });
const putOpen = () => post({ kind: "open", open });
const putAnswer = (answer: Answer) => post({ kind: "answer", answer });
const tick = () => post({ kind: "tick", elapsedMs, partial, level });
const showAll = () => post({ kind: "all", head, parts, open, answers, elapsedMs, partial, past });

/** The card's size kept on top: a column beside the meeting. */
const ON_TOP = { width: 380, height: 640 };

/** The card, in a window of its own above the meeting when atomd may. */
async function openCard(onTop: boolean): Promise<string> {
  const { leaf } = (await call("atomd.view.open", { view: "card", focus: !onTop })) as { leaf: string };
  if (onTop) await popOut(leaf);
  return leaf;
}

/** The card in a small window kept on top. No window of its own here (a
 * phone) or the user said no: the tab will do. */
async function popOut(leaf: string) {
  await call("atomd.view.popOut", { leaf, onTop: true, size: ON_TOP }).catch(() => {});
}

/** The meetings written before, newest first, for the card when none is on. */
async function lookBack() {
  try {
    const page = await vault.queryMarkdown({
      where: { folder: folder() },
      select: ["path", "basename", "created", "frontmatter"],
      sort: { field: "created", desc: true },
      limit: 8,
    });
    past = page.rows.map((r) => {
      const fm = (r.frontmatter ?? {}) as { topic?: unknown; time?: unknown };
      const named = (r.basename ?? r.path).replace(/^\d{4}-\d{2}-\d{2} \d{2}-\d{2} ?/, "");
      // Its topic, else a name the user gave it, else its time.
      const title = typeof fm.topic === "string" && fm.topic ? fm.topic
        : named && named !== t("note.title") ? named
        : typeof fm.time === "string" ? fm.time : r.basename ?? r.path;
      return { path: r.path, title, when: r.created ?? 0 };
    });
    post({ kind: "past", past });
  } catch {
    // Not indexed yet: none shown.
  }
}

// ------------------------------------------------------------ the meeting

let rec: Recording | null = null;
/** What the recording on records. */
let recSource: Settings["source"] = "mic";
/** The segments taken in, so the ones the end brings again aren't twice. */
let heardKeys = new Set<string>();
let stamp = "";
let startedAt = 0;
/** Lines heard but not yet in the note. */
let unwritten: Line[] = [];
let written = 0;
/** The user's notes and marks, for the end. */
let mine: Line[] = [];
/** The whole meeting so far, as the model last put it; and its take at the end. */
let summary = "";
let ending: PartTake | null = null;
/** When the model last read, and whether it is reading now. */
let looked = 0;
let reading = false;
let flushing: ReturnType<typeof setTimeout> | null = null;
let thinking: ReturnType<typeof setInterval> | null = null;
/** When something was last heard (quiet microphones are told). */
let heardAt = 0;
/** Paused by the user: a call going quiet doesn't end it. */
let pausedByUser = false;
/** Started for a call it noticed: its end is noticed too. */
let auto = false;

const two = (n: number) => String(n).padStart(2, "0");
function now() {
  const d = new Date();
  return {
    date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
    time: `${two(d.getHours())}:${two(d.getMinutes())}`,
    file: `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`,
  };
}

/** A line into the meeting: the open part, and soon the note. */
function add(line: Line) {
  open = [...open, line];
  unwritten.push(line);
  // Into the note soon, a few lines at a time.
  flushing ??= setTimeout(() => {
    flushing = null;
    void flush();
  }, 2_000);
  putOpen();
}

function heardLine(text: string, endMs: number | undefined, from: unknown) {
  const key = `${String(from ?? "")}|${endMs ?? ""}|${text}`;
  if (heardKeys.has(key)) return;
  heardKeys.add(key);
  const ms = endMs ?? elapsedMs;
  add({ at: clock(ms), ms, text, who: whoOf(from, recSource) });
}

/** `base.md`, else `base 2.md`, `base 3.md`…: the first not taken. */
async function freePath(base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const path = n === 1 ? `${base}.md` : `${base} ${n}.md`;
    const taken = await vault.read(path).then(() => true, () => false);
    if (!taken || n > 50) return path;
  }
}

/** An error as the card says it: the host's code in the user's words. */
function plain(e: unknown): string {
  const code = errorCode(e);
  const known: Record<string, string> = {
    ERR_MIC_DENIED: "error.micDenied",
    ERR_MIC_BUSY: "error.micBusy",
    ERR_UNSUPPORTED: "error.unsupported",
  };
  return code && known[code] ? t(known[code]) : errorText(e);
}

/** The best this device records of what the user chose. */
async function source(): Promise<Settings["source"]> {
  const can: string[] = await recording.listSources().catch(() => ["mic"]);
  if (can.includes(prefs.source)) return prefs.source;
  return can.includes("both") ? "both" : "mic";
}

async function start(app?: string) {
  if (head.state !== "idle") return;
  if (!app) auto = false;
  closeOffer();
  calls.begin(Date.now());
  await load();
  const at = now();
  stamp = at.file;
  startedAt = Date.now();
  const path = await freePath(`${folder()}/${at.date} ${at.time.replace(":", "-")} ${t("note.title")}`);
  unwritten = [];
  written = 0;
  mine = [];
  summary = "";
  ending = null;
  parts = [];
  chapters = [];
  open = [];
  answers = [];
  elapsedMs = 0;
  level = 0;
  partial = blankHeard();
  pausedByUser = false;
  looked = heardAt = Date.now();
  head = { ...blankHead(), state: "starting", app: app ?? null };
  showAll();
  try {
    await vault.create(path, { text: meetingMd({ date: at.date, time: at.time, app: app ?? null, title: t("note.title"), transcript: t("note.transcript") }) });
    const leaf = await openCard(false).catch(() => null);
    recSource = await source();
    heardKeys = new Set();
    rec = await recording.start({ source: recSource, lang: prefs.lang || undefined });
    if (leaf) void popOut(leaf);
  } catch (e) {
    rec = null;
    setHead({ state: "idle", error: plain(e) });
    return;
  }
  setHead({ state: "recording", note: path });
  rec.onFinal((s) => {
    const text = s.text.trim();
    if (!text) return;
    heardAt = Date.now();
    heardLine(text, s.endMs, s.from);
    partial = blankHeard();
    tick();
  });
  rec.onPartial((text: string, from?: unknown) => {
    heardAt = Date.now();
    partial = { text, who: whoOf(from, recSource) };
    tick();
  });
  rec.onStatus((s) => {
    elapsedMs = s.elapsedMs;
    level = s.level;
    tick();
    if (head.state === "ending") return;
    const quiet = s.state === "recording" && Date.now() - heardAt > QUIET_MS && s.level < 0.02;
    setHead({ state: s.state === "starting" ? "starting" : s.state, pausedBy: s.state === "paused" ? (s.pausedBy ?? null) : null, quiet });
  });
  // Ended not by us (the status bar's dot, the time limit, a failure): wrap up all the same.
  rec.onEnded((e) => {
    if (rec && head.state !== "ending") void finish(e.audio?.path ?? null, e.error ? plain(e.error) : null);
  });
  thinking = setInterval(() => {
    if (due(Date.now())) void think(false);
  }, TICK_MS);
}

/** What was heard, onto the end of the note, without reading it back. */
async function flush() {
  const path = head.note;
  if (!path || !unwritten.length) return;
  const lines = unwritten.splice(0);
  try {
    await vault.append(path, lines.map((l) => lineMd(l, words) + "\n").join(""));
    written += lines.filter((l) => !l.kind).length;
  } catch (e) {
    unwritten.unshift(...lines);
    setHead({ error: plain(e) });
  }
}

/** The words the note uses, in the user's language. */
const words = { me: () => t("who.me"), them: () => t("who.them") };

const TICK_MS = 5_000;
/** Nothing heard for this long while recording, and no sound: told. */
const QUIET_MS = 45_000;
/** The first take as soon as there is this much to read, */
const FIRST_CHARS = 80;
/** and later ones early when this much is new. */
const MANY_CHARS = 1_500;

const said = (lines: Line[]) => transcript(lines);

/** Time for the model to read again: soon at first, then at the pace the
 * user chose, sooner when much was said; not while it can't be used. */
function due(now: number) {
  const n = open.reduce((sum, l) => sum + l.text.length, 0);
  if (!n || reading || head.setup || head.state === "paused") return false;
  const every = EVERY[prefs.pace] * 1000;
  if (!summary) return n >= FIRST_CHARS || now - looked >= Math.min(every, 20_000);
  return n >= MANY_CHARS || now - looked >= every;
}

/** The parts read so far, as the end reads them. */
const chaptersText = () =>
  chapters.map((c) => `[${c.from}–${c.to}] ${c.take.topic}: ${c.take.gist}${c.take.points.length ? " (" + c.take.points.join("; ") + ")" : ""}`).join("\n");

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
    const heard = final ? said([...mine.filter((l) => !lines.includes(l)), ...lines]) : said(lines);
    const asked = messages(t("ai.language"), summary, heard, final, about(), final ? chaptersText() : "");
    const stream = await ai.chatStream(asked, (piece) => {
      text += piece;
      part.take = parse(text, false);
      putPart(part);
    }, { model: prefs.model || undefined, temperature: 0.3, maxTokens: final ? 2000 : 1200 });
    const take = parse((await stream.done).text);
    if (!take) throw new Error(t("error.answer"));
    part.take = take;
    part.thinking = false;
    summary = take.summary || summary;
    if (final) ending = take;
    else if (lines.length) chapters.push({ from: lines[0].at, to: lines[lines.length - 1].at, take });
    putPart(part);
  } catch (e) {
    // Back as it was: its lines are new again, half an answer doesn't stay.
    parts = parts.filter((p) => p !== part);
    post({ kind: "drop", id: part.id });
    open = [...lines, ...open];
    putOpen();
    setHead({ setup: needsSetup(e), error: needsSetup(e) ? null : plain(e) });
  } finally {
    reading = false;
  }
}

/** The user's question, answered beside the meeting from what was said. */
async function ask(q: string) {
  const text = q.trim();
  if (!text) return;
  const answer: Answer = { id: ++nextAnswer, at: clock(elapsedMs), question: text, text: "", thinking: true };
  answers.push(answer);
  answers.splice(0, Math.max(0, answers.length - ANSWERS_MAX));
  putAnswer(answer);
  const heard = said([...parts.flatMap((p) => p.lines), ...open]);
  try {
    const stream = await ai.chatStream(question(t("ai.language"), summary, heard, text, about()), (piece) => {
      answer.text += piece;
      putAnswer(answer);
    }, { model: prefs.model || undefined, temperature: 0.3, maxTokens: 500 });
    answer.text = (await stream.done).text.trim();
  } catch (e) {
    if (needsSetup(e)) setHead({ setup: true });
    answer.error = needsSetup(e) ? t("card.setup") : plain(e);
  }
  answer.thinking = false;
  putAnswer(answer);
}

/** A note of the user's, or a mark on what is being said now. */
function mineLine(kind: "note" | "mark", text: string) {
  if (!rec || head.state === "idle" || head.state === "ending") return;
  const line: Line = { at: clock(elapsedMs), ms: elapsedMs, text, kind };
  mine.push(line);
  add(line);
}

function mark() {
  const last = [...open].reverse().find((l) => !l.kind) ?? parts.at(-1)?.lines.at(-1);
  mineLine("mark", partial.text.trim() || last?.text || t("mark.moment"));
}

async function pause() {
  pausedByUser = true;
  await rec?.pause();
}

async function resume() {
  pausedByUser = false;
  await rec?.resume();
}

async function stop() {
  if (!rec || head.state === "ending" || head.state === "idle") return;
  closeOffer();
  setHead({ state: "ending" });
  let audioPath: string | null = null;
  let error: string | null = null;
  try {
    const done = await rec.stop({ to: `recordings/${stamp}.m4a` });
    audioPath = done.audio?.path ?? null;
    // Whatever the last events didn't bring.
    for (const s of done.segments.slice(written + unwritten.filter((l) => !l.kind).length)) {
      if (s.text.trim()) heardLine(s.text.trim(), s.endMs, s.from);
    }
  } catch (e) {
    error = plain(e);
  }
  await finish(audioPath, error);
}

/** The meeting is over: the rest into the note, the meeting written above
 * what was said, the audio with it. */
async function finish(audioPath: string | null, error: string | null) {
  rec = null;
  partial = blankHeard();
  level = 0;
  setHead({ state: "ending", quiet: false, pausedBy: null });
  tick();
  if (flushing) clearTimeout(flushing);
  if (thinking) clearInterval(thinking);
  flushing = thinking = null;
  await flush();
  while (reading) await new Promise((r) => setTimeout(r, 200));
  if (!head.setup) await think(true);
  const path = head.note;
  if (path) await writeUp(path, audioPath);
  auto = false;
  // The calls on now were recorded: not offered again while they go on.
  calls.declineAll();
  setHead({ state: "idle", error: error ?? head.error });
  void lookBack();
}

/** The meeting written into its note above what was said: the audio, the
 * summary, decisions, who does what, the parts, the user's notes, the
 * answers; its properties at the top. */
async function writeUp(path: string, audioPath: string | null) {
  let embed = "";
  if (audioPath) {
    const saved = await vault.attach(path, `${stamp}.m4a`, { from: audioPath }).catch(() => null);
    if (saved) embed = saved.markdown;
  }
  const last = ending ?? parts.findLast((p) => p.take)?.take ?? null;
  const section = partsMd({
    embed,
    summary: ending?.summary || summary,
    decisions: ending?.decisions ?? [],
    todos: ending?.todos ?? [],
    open: ending?.points ?? [],
    next: ending ? ending.suggestions : [],
    chapters,
    mine,
    answers: answers.filter((a) => a.text && !a.error),
    words: {
      summary: t("note.summary"), decisions: t("note.decisions"), todos: t("note.todos"), open: t("note.open"),
      next: t("note.next"), parts: t("note.parts"), mine: t("note.mine"), answers: t("note.answers"),
      question: t("note.question"), answer: t("note.answer"), mark: "⭐", note: "✎",
    },
  });
  const heading = `## ${t("note.transcript")}`;
  await vault.process(path, (md) => (md.includes(heading) ? md.replace(heading, section + heading) : md + "\n" + section)).catch(() => {});
  const minutes = Math.max(1, Math.round(elapsedMs / 60_000));
  await vault.setFrontmatter(path, { set: { duration: minutes, ...(last?.topic ? { topic: last.topic } : {}) } }).catch(() => {});
  toast.show(t("done", { note: path.split("/").pop()!.replace(/\.md$/, "") }));
}

// ------------------------------------------------------------ a recording left behind

/** A recording atomd kept when it ended mid-meeting: a note of its own,
 * the audio in it, and what was said once it is transcribed. */
recording.onRecovered(async ({ path: audioPath }) => {
  await load();
  const at = now();
  const path = `${folder()}/${at.date} ${at.time.replace(":", "-")} ${t("note.recovered")}.md`;
  try {
    await vault.create(path, { text: meetingMd({ date: at.date, time: at.time, app: null, title: t("note.recovered"), transcript: t("note.transcript") }) });
    const saved = await vault.attach(path, audioPath.split("/").pop()!, { from: audioPath });
    toast.show(t("recovered.saved"));
    const heard = await voice.transcribe({ from: audioPath }, { timestamps: true, lang: prefs.lang || undefined });
    const lines: Line[] = heard.segments.filter((s) => s.text.trim()).map((s) => ({ at: clock(s.startMs ?? 0), ms: s.startMs ?? 0, text: s.text.trim() }));
    await vault.append(path, lines.map((l) => lineMd(l, words) + "\n").join(""));
    let section = `## ${t("note.summary")}\n\n${saved.markdown}\n\n`;
    try {
      const answer = await ai.chat(messages(t("ai.language"), "", said(lines), true, about()), { model: prefs.model || undefined, temperature: 0.3, maxTokens: 2000 });
      const take = parse(answer.text);
      if (take) {
        section = partsMd({
          embed: saved.markdown, summary: take.summary, decisions: take.decisions, todos: take.todos, open: take.points,
          next: take.suggestions, chapters: [], mine: [], answers: [],
          words: {
            summary: t("note.summary"), decisions: t("note.decisions"), todos: t("note.todos"), open: t("note.open"),
            next: t("note.next"), parts: t("note.parts"), mine: t("note.mine"), answers: t("note.answers"),
            question: t("note.question"), answer: t("note.answer"), mark: "⭐", note: "✎",
          },
        });
      }
    } catch {
      // No model: the transcript and the audio will do.
    }
    const heading = `## ${t("note.transcript")}`;
    await vault.process(path, (md) => md.replace(heading, section + heading));
    toast.show(t("recovered.done", { note: path.split("/").pop()!.replace(/\.md$/, "") }));
  } catch (e) {
    toast.show(t("recovered.failed", { error: plain(e) }));
  }
});

// ------------------------------------------------------------ noticing a call

const calls = new Calls((app) => listed(prefs.ignore, app));
/** The call ended: offered once to stop. */
let offeredOver = false;
/** The call it offered to record, until answered. */
let offered: { id: string; name: string } | null = null;

const NOTE_CALL = "call";
const NOTE_OVER = "over";

function closeOffer() {
  offered = null;
  void notifications.close(NOTE_CALL).catch(() => {});
  void notifications.close(NOTE_OVER).catch(() => {});
  if (head.offer) setHead({ offer: null });
}

async function look(now = Date.now()) {
  if (head.state === "recording" || head.state === "paused") {
    if (auto && !offeredOver && !pausedByUser && calls.over(now)) {
      offeredOver = true;
      setHead({ offer: { kind: "over" } });
      void notifications.show(NOTE_OVER, { title: t("over.title"), body: t("over.message") }).catch(() => {});
    }
    return;
  }
  if (offered) {
    // The call it offered ended unanswered: the offer goes with it.
    if (!calls.ongoing(offered.id)) closeOffer();
    return;
  }
  const call = calls.started(now);
  if (!call || !prefs.ask || head.state !== "idle") return;
  offered = call;
  setHead({ offer: { kind: "call", app: call.name } });
  void notifications.show(NOTE_CALL, { title: t("ask.title", { app: call.name }), body: t("ask.message") }).catch(() => {});
}

/** The user took the offer: on the card or by pressing the notification. */
async function accept() {
  const kind = head.offer?.kind;
  if (kind === "over") return void stop();
  const call = offered;
  if (!call) return;
  auto = true;
  offeredOver = false;
  await start(call.name);
}

function dismiss() {
  if (head.offer?.kind === "call" && offered) calls.decline(offered.id);
  closeOffer();
}

notifications.onPressed(({ id }) => {
  if (id === NOTE_CALL || id === NOTE_OVER) void accept();
});

audio.onChanged((apps) => {
  calls.see(apps, Date.now());
  void look();
});
void load().then(async () => {
  calls.see(await audio.listApps().catch(() => []), Date.now());
  // Time passing makes a call long enough, or over.
  setInterval(() => void look(), 2_000);
  void lookBack();
});

// ------------------------------------------------------------ the user

panel.onMessage<Ask>(({ data }) => {
  if (!data || typeof data !== "object") return;
  if ("ask" in data) return void showAll();
  if ("write" in data) return void (data.write.trim() && mineLine("note", data.write.trim()));
  if ("question" in data) return void ask(data.question);
  if ("open" in data) return void workspace.openFile(data.open);
  switch (data.do) {
    case "start": return void start();
    case "stop": return void stop();
    case "pause": return void pause();
    case "resume": return void resume();
    case "mark": return mark();
    case "accept": return void accept();
    case "dismiss": return dismiss();
    case "refresh":
      setHead({ setup: false });
      return void think(false);
    case "note": if (head.note) void workspace.openFile(head.note); return;
  }
});

commands.onInvoked((id) => {
  if (id === "meeting.start") void start();
  else if (id === "meeting.stop") void stop();
  else if (id === "meeting.mark") mark();
  else if (id === "meeting.open-card") void openCard(head.state !== "idle");
});
