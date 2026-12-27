// Meeting assistant: when an app is on a call (it takes the microphone and
// plays sound, whatever the app) it offers to record, in a notification
// and on the card, never in the way of the call. Recording (the
// microphone and the meeting's sound, each recognized on its own: the
// user is the one, the others told apart by their voices), it writes what is said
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
import en from "./i18n/en.json";
import zhCN from "./i18n/zh-CN.json";
import zhTW from "./i18n/zh-TW.json";
import { errorCode, errorText, needsSetup, question, type Told, TOKENS, transcript } from "./src/assist";
import { Calls, listed } from "./src/calls";
import { lineMd, linesOf, meetingMd, place, type Titles, withRows } from "./src/note";
import {
  type Answer, ANSWERS_MAX, type Ask, blankHeard, calledBy, clock, type Head, head as blankHead, type Heard, type Line,
  nobody, type Past, type People, type Show, whoOf,
} from "./src/protocol";
import { type Model, Reader, type Result, type Shown } from "./src/reader";
import { missed, renamed, settle, spoken, Voices } from "./src/speakers";
import { type Pace, TICK_MS } from "./src/strategy";

type Settings = {
  ask: boolean; ignore: string; source: "both" | "system" | "mic"; speakers: boolean; lang: string; model: string; pace: Pace;
  me: string; terms: string; folder: string;
};
const DEFAULTS: Settings = {
  ask: true, ignore: "", source: "both", speakers: true, lang: "", model: "", pace: "normal", me: "", terms: "", folder: "Meetings",
};
let prefs = DEFAULTS;
const load = async () => {
  prefs = { ...DEFAULTS, ...(await settings.get<Partial<Settings>>().catch(() => ({}))) };
};
const told = (): Told => ({ language: t("ai.language"), about: { me: prefs.me, terms: prefs.terms }, called });
const folder = () => prefs.folder.replace(/^\/+|\/+$/g, "") || "Meetings";
// A model chosen anew may work: try it at the next tick.
settings.onChanged(() => void load().then(() => {
  reader?.retry();
  setHead({ setup: false });
}));

/** The user's model, as the reader asks it. */
const model: Model = (_read, messages, maxTokens, onText) => {
  let text = "", cancelled = false;
  const stream = ai.chatStream(messages, (piece) => {
    text += piece;
    if (!cancelled) onText?.(text);
  }, { model: prefs.model || undefined, temperature: 0.3, maxTokens });
  return {
    done: stream.then((s) => s.done).then((r) => r.text),
    cancel: () => {
      cancelled = true;
      void stream.then((s) => s.cancel()).catch(() => {});
    },
  };
};

// ------------------------------------------------------------ the card

let head: Head = blankHead();
/** The meeting as the model reads it: its parts, what is new, what to say. */
let reader: Reader | null = null;
let answers: Answer[] = [];
let past: Past[] = [];
let elapsedMs = 0;
let level = 0;
let partial: Heard = blankHeard();
let nextAnswer = 0;

const post = (m: Show) => panel.post(m, { view: "card" });
function setHead(change: Partial<Head>) {
  const next = { ...head, ...change };
  if (JSON.stringify(next) === JSON.stringify(head)) return;
  head = next;
  post({ kind: "head", head });
}
const putAnswer = (answer: Answer) => post({ kind: "answer", answer });
const tick = () => post({ kind: "tick", elapsedMs, partial, level });
const showAll = () =>
  post({ kind: "all", head, parts: reader?.parts ?? [], open: reader?.open ?? [], say: reader?.say ?? { texts: [] }, answers, elapsedMs, partial, past, people });
/** The reader, on the card. */
const shown: Shown = {
  part: (part) => post({ kind: "part", part }),
  drop: (id) => post({ kind: "drop", id }),
  open: (open) => post({ kind: "open", open }),
  say: (say) => post({ kind: "say", say }),
  outcome: (e) => setHead({ setup: e !== null && needsSetup(e), error: e === null || needsSetup(e) ? null : plain(e) }),
};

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
/** The voices heard, and the names the user gave them. */
let voices = new Voices();
let people: People = nobody();
/** Every line of the meeting, as it stands in the note. */
let said: Line[] = [];
/** The segments taken in, so the ones the end brings again aren't twice. */
let heardKeys = new Set<string>();
let stamp = "";
let startedAt = 0;
/** Lines heard but not yet in the note. */
let unwritten: Line[] = [];
let written = 0;
/** The last lines on their way into the note. */
let writing: Promise<unknown> = Promise.resolve();
let flushing: ReturnType<typeof setTimeout> | null = null;
let ticking: ReturnType<typeof setInterval> | null = null;
/** When something was last heard (quiet microphones are told). */
let heardAt = 0;
/** While the live model failed: the audio is looked through for what was
 * said then. */
let gaps: { from: number; to: number }[] = [];
/** What was said this long before a failure may be lost with it: a turn. */
const LOST_MS = 45_000;
/** It is told a little after it hears again. */
const SLIP_MS = 5_000;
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

/** A line into the meeting: for the model, and soon in the note. */
function add(line: Line) {
  reader?.add(line);
  said.push(line);
  unwritten.push(line);
  // Into the note soon, a few lines at a time.
  flushing ??= setTimeout(() => {
    flushing = null;
    void flush();
  }, 2_000);
}

type Segment = { text: string; startMs?: number; endMs?: number; from?: unknown; speaker?: string };

function heardLine({ text: raw, startMs, endMs, from, speaker }: Segment) {
  const text = raw.trim();
  const key = `${String(from ?? "")}|${endMs ?? ""}|${speaker ?? ""}|${text}`;
  if (heardKeys.has(key)) return;
  heardKeys.add(key);
  const ms = endMs ?? elapsedMs;
  const side = whoOf(from, recSource);
  add({ at: clock(ms), ms, from: startMs ?? ms, text, ...spoken(side, speaker && side !== "me" ? voices.key(speaker) : undefined, people) });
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
    ERR_ANSWER: "error.answer",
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
  reader = new Reader({ now: Date.now, told, pace: () => prefs.pace, model, shown });
  answers = [];
  said = [];
  gaps = [];
  voices = new Voices();
  people = nobody();
  elapsedMs = 0;
  level = 0;
  partial = blankHeard();
  pausedByUser = false;
  heardAt = Date.now();
  head = { ...blankHead(), state: "starting", app: app ?? null };
  showAll();
  try {
    await vault.create(path, { text: meetingMd({ date: at.date, time: at.time, app: app ?? null, title: t("note.title"), transcript: t("note.transcript") }) });
    const leaf = await openCard(false).catch(() => null);
    recSource = await source();
    people = nobody(recSource === "mic");
    post({ kind: "people", people });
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
    if (!s.text.trim()) return;
    heardAt = Date.now();
    heardLine(s);
    partial = blankHeard();
    tick();
  });
  rec.onPartial((text: string, from?: unknown) => {
    heardAt = Date.now();
    reader?.hearing();
    partial = { text, who: whoOf(from, recSource) };
    tick();
  });
  rec.onStatus((s) => {
    elapsedMs = s.elapsedMs;
    level = s.level;
    tick();
    if (head.state === "ending") return;
    if (reader) reader.paused = s.state === "paused";
    if (s.error || head.deaf) {
      const last = gaps[gaps.length - 1], from = Math.max(0, elapsedMs - LOST_MS);
      if (last && last.to >= from) last.to = elapsedMs + SLIP_MS;
      else gaps.push({ from, to: elapsedMs + SLIP_MS });
    }
    const quiet = !s.error && s.state === "recording" && Date.now() - heardAt > QUIET_MS && s.level < 0.02;
    setHead({ state: s.state === "starting" ? "starting" : s.state, pausedBy: s.state === "paused" ? (s.pausedBy ?? null) : null, quiet, deaf: !!s.error });
  });
  // Ended not by us (the status bar's dot, the time limit, a failure): wrap up all the same.
  rec.onEnded((e) => {
    if (rec && head.state !== "ending") void finish(e.audio?.path ?? null, e.error ? plain(e.error) : null);
  });
  ticking = setInterval(() => reader?.step(), TICK_MS);
}

/** What was heard, onto the end of the note, without reading it back. */
async function flush() {
  const path = head.note;
  if (!path || !unwritten.length) return;
  const lines = unwritten.splice(0);
  try {
    const adding = vault.append(path, lines.map((l) => rowOf(l) + "\n").join(""));
    writing = adding.catch(() => {});
    await adding;
    written += lines.filter((l) => !l.kind).length;
  } catch (e) {
    unwritten.unshift(...lines);
    setHead({ error: plain(e) });
  }
}

/** What a voice goes by: its name, else `说话人 1`. */
const byNumber = (n: string) => t("who.speaker", { n });
function called(key: string) {
  return calledBy(key, people.names, byNumber);
}
/** In a file of its own, not this meeting's. */
const unnamed = (key: string) => calledBy(key, {}, byNumber);
/** Who said a line, as the note has it; `""` when it can't be told. */
const nameOf = (l: Line, named = called) => (l.who === "me" ? t("who.me") : l.speaker ? named(l.speaker) : "");
const rowOf = (l: Line) => lineMd(l, nameOf(l));

/** Who said what is known better now: `change` says so, and how some
 * lines are then. The note, the card and the model follow. */
async function correct(change: () => Map<Line, Line[]>) {
  const before = said.map(rowOf);
  const to = change();
  const rows = new Map<string, string>();
  const put = (lines: Line[]) => lines.flatMap((l) => to.get(l) ?? [l]);
  said.forEach((l, i) => {
    const row = put([l]).map(rowOf).join("\n");
    if (row !== before[i]) rows.set(before[i], row);
  });
  said = put(said);
  unwritten = put(unwritten);
  reader?.correct(to);
  if (to.size) showAll();
  else post({ kind: "people", people });
  return rows;
}

/** The user says who a voice is: a name, or themselves (`me`). */
async function name(voice: string, as: string | { me: true }) {
  const old = called(voice), numbered = !people.names[voice];
  const rows = await correct(() => {
    if (typeof as === "string") {
      const { [voice]: _, ...rest } = people.names;
      people = { ...people, names: as.trim() ? { ...rest, [voice]: as.trim() } : rest };
      return new Map();
    }
    people = { ...people, me: voice };
    return new Map(said.filter((l) => !l.kind && l.speaker).map((l) => {
      const { speaker, ...rest } = l;
      return [l, [{ ...rest, ...spoken(undefined, speaker, people) }]];
    }));
  });
  const path = head.note;
  if (!path) return;
  await writing;
  const now = typeof as === "string" ? called(voice) : t("who.me");
  // What the model wrote of `说话人 1` is about them too.
  await vault.process(path, (md) => (numbered ? renamed(withRows(md, rows), old, now) : withRows(md, rows))).catch((e) => setHead({ error: plain(e) }));
}

/** The audio read again whole, by a model that tells voices apart: who
 * said each line put right, and what the live model missed put in. Without
 * one, or not in time, the lines stay as they are. */
async function tellApart(from: string) {
  const late = (gaps.length ? 120_000 : 45_000) + elapsedMs / 30;
  try {
    const heard = await Promise.race([
      voice.transcribe({ from }, { speakers: true, lang: prefs.lang || undefined }),
      new Promise<null>((done) => setTimeout(() => done(null), late)),
    ]);
    if (!heard) return console.warn("meeting: the speakers weren't told apart in time");
    const lost = missed(said, heard.segments, gaps);
    const to = await settle([...said, ...lost], heard.segments, people, recSource === "both", () => new Promise((next) => setTimeout(next, 0)));
    if (!said.some((l) => !l.kind)) {
      for (const l of lost) for (const as of to.get(l) ?? [l]) add(as);
      return await flush();
    }
    // Each after the line said before it.
    const first = said[0], early = lost.filter((l) => l.ms < first.ms), as = (l: Line) => to.get(l) ?? [l];
    for (const l of lost.slice(early.length)) {
      const by = said.findLast((x) => x.ms <= l.ms) ?? first;
      to.set(by, [...as(by), ...as(l)]);
    }
    if (early.length) to.set(first, [...early.flatMap(as), ...as(first)]);
    const rows = await correct(() => to);
    if (rows.size && head.note) await vault.process(head.note, (md) => withRows(md, rows));
  } catch (e) {
    if (errorCode(e) !== "ERR_NO_MODEL") console.warn(`meeting: the speakers weren't told apart: ${errorText(e)}`);
  }
}

/** Nothing heard for this long while recording, and no sound: told. */
const QUIET_MS = 45_000;
/** The user's question, answered beside the meeting from what was said. */
async function ask(q: string) {
  const text = q.trim();
  if (!text) return;
  const answer: Answer = { id: ++nextAnswer, at: clock(elapsedMs), question: text, text: "", thinking: true };
  answers.push(answer);
  answers.splice(0, Math.max(0, answers.length - ANSWERS_MAX));
  putAnswer(answer);
  const heard = transcript([...(reader?.parts.flatMap((p) => p.lines) ?? []), ...(reader?.open ?? [])], called);
  try {
    const stream = await ai.chatStream(question(told(), reader?.summary ?? "", heard, text), (piece) => {
      answer.text += piece;
      putAnswer(answer);
    }, { model: prefs.model || undefined, temperature: 0.3, maxTokens: TOKENS.question });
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
  add({ at: clock(elapsedMs), ms: elapsedMs, text, kind });
}

function mark() {
  const last = reader?.recent.findLast((l) => !l.kind);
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
      if (s.text.trim()) heardLine(s);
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
  if (ticking) clearInterval(ticking);
  flushing = ticking = null;
  await flush();
  if (audioPath && prefs.speakers) await tellApart(audioPath);
  await reader?.end();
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
  if (!reader) return;
  await putResult(path, reader, embed, answers.filter((a) => a.text && !a.error)).catch(() => {});
  const { topic } = reader.result();
  const minutes = Math.max(1, Math.round(elapsedMs / 60_000));
  await vault.setFrontmatter(path, { set: { duration: minutes, ...(topic ? { topic } : {}) } }).catch(() => {});
  toast.show(t("done", { note: named(path) }));
}

const named = (path: string) => path.split("/").pop()!.replace(/\.md$/, "");

const CATALOGS = [en, zhCN, zhTW];
const inAll = (key: keyof typeof en) => CATALOGS.map((c) => c[key]);
const titles: Titles = {
  summary: inAll("note.summary"), parts: inAll("note.parts"), mine: inAll("note.mine"), answers: inAll("note.answers"),
  transcript: inAll("note.transcript"), me: inAll("who.me"), them: inAll("who.them"), speaker: inAll("who.speaker"),
};

/** What the reader made of the meeting, in its file: in place of what a
 * read before put there. */
async function putResult(path: string, from: Reader, embed: string, asked: Answer[]) {
  const r: Result = from.result();
  await vault.process(path, (md) => place(md, {
    embed, summary: r.summary, decisions: r.decisions, todos: r.todos, open: r.open, next: r.next, chapters: r.chapters,
    mine: from.mine, answers: asked,
    words: {
      summary: t("note.summary"), decisions: t("note.decisions"), todos: t("note.todos"), open: t("note.open"),
      next: t("note.next"), parts: t("note.parts"), mine: t("note.mine"), answers: t("note.answers"),
      question: t("note.question"), answer: t("note.answer"), mark: "⭐", note: "✎",
    },
  }, titles));
}

// ------------------------------------------------------------ a meeting already over

/** Reads a meeting that is already written down: only its end. */
async function readOver(lines: Line[], named = unnamed): Promise<{ reader: Reader; error: unknown | null }> {
  let error: unknown | null = null;
  const nothing = () => {};
  const over = new Reader({
    now: Date.now, told: () => ({ ...told(), called: named }), pace: () => prefs.pace, model,
    shown: { part: nothing, drop: nothing, open: nothing, say: nothing, outcome: (e) => (error = e) },
  });
  over.paused = true;
  for (const line of lines) over.add(line);
  return { reader: over, error: (await over.end()) ? null : error };
}

/** The files being summarized again. */
const again = new Set<string>();

/** Summarizes the meeting in file `path` again from what was said: one
 * whose end failed, or that atomd ended in the middle of. */
async function resummarize(path: string | null) {
  if (!path || again.has(path)) return;
  // The one on is summed up when it ends.
  if (path === head.note && head.state !== "idle") return;
  again.add(path);
  try {
    await load();
    const md = (await vault.read(path)).text ?? "";
    const lines = linesOf(md, titles);
    if (!lines) return toast.show(t("again.none"));
    toast.show(t("again.working"));
    const { reader: over, error } = await readOver(lines);
    if (error) throw error;
    await putResult(path, over, "", []);
    const { topic } = over.result();
    const minutes = Math.max(1, Math.round(lines[lines.length - 1].ms / 60_000));
    const timed = /^---\n(?:(?!---)[^\n]*\n)*?duration:/.test(md);
    await vault.setFrontmatter(path, { set: { ...(timed ? {} : { duration: minutes }), ...(topic ? { topic } : {}) } }).catch(() => {});
    toast.show(t("again.done", { note: named(path) }));
    void lookBack();
  } catch (e) {
    toast.show(t("again.failed", { error: needsSetup(e) ? t("card.setup") : plain(e) }));
  } finally {
    again.delete(path);
  }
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
    const lang = prefs.lang || undefined;
    const heard = await voice.transcribe({ from: audioPath }, { speakers: true, lang })
      .catch(() => voice.transcribe({ from: audioPath }, { timestamps: true, lang }));
    const each = new Voices();
    const lines: Line[] = heard.segments.filter((s) => s.text.trim()).map((s) => ({
      at: clock(s.startMs ?? 0), ms: s.startMs ?? 0, text: s.text.trim(), ...(s.speaker ? { speaker: each.key(s.speaker) } : {}),
    }));
    await vault.append(path, lines.map((l) => lineMd(l, nameOf(l, unnamed)) + "\n").join(""));
    // No model, or it failed: the transcript and the audio will do.
    const { reader: over } = await readOver(lines);
    await putResult(path, over, saved.markdown, []);
    toast.show(t("recovered.done", { note: named(path) }));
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
  if ("voice" in data) return void name(data.voice, data.name);
  if ("me" in data) return void name(data.me, { me: true });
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
      reader?.retry();
      return void reader?.read();
    case "note": if (head.note) void workspace.openFile(head.note); return;
  }
});

commands.onInvoked((id, { path }) => {
  if (id === "meeting.start") void start();
  else if (id === "meeting.stop") void stop();
  else if (id === "meeting.mark") mark();
  else if (id === "meeting.resummarize") void resummarize(path);
  else if (id === "meeting.open-card") void openCard(head.state !== "idle");
});
