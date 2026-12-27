// The model's part, in three reads (when: strategy.ts; what is kept
// between them: reader.ts).
//
// - A part of the meeting, as it goes: a topic and a gist, the points
//   being discussed, what was decided and who took on what while the words
//   are still there, what the user could say, the summary carried forward.
// - Something to say, at once: one or two lines from the last words.
// - The end: the whole meeting. What was said is read again when it fits
//   WHOLE_CHARS, and divided into chapters; else what the parts came to.
//
// It answers in lines, so the card fills in while it writes. What it is
// sent stays bounded however long the meeting: every piece has its most.

import type { ChatMessage } from "../atomd/api";
import { clip, fit, type Noted } from "./memory";
import { type Chapter, type Line, msOf, type PartTake } from "./protocol";
import type { Trigger } from "./strategy";

/** A part's words, at most: what waits beyond it is the next part's. */
export const NEW_MAX = 12_000;
/** The end reads all that was said when it is at most this long: about
 * four hours of Chinese or an hour and a half of English, in reach of a
 * model with 128k tokens. A smaller one refuses it, and the end reads
 * what the parts came to instead. */
export const WHOLE_CHARS = 80_000;
/** The parts' takes the end reads, at most. */
export const PARTS_CHARS = 10_000;
/** The decisions and action items noted on the way, at most. */
export const NOTED_CHARS = 12_000;
/** The user's own notes and marks, when what was said isn't read again. */
export const MINE_CHARS = 4_000;
/** What was said before a question, at most. */
export const ASK_CHARS = 8_000;
/** The last words the fast read gets: about two minutes. */
export const SAY_CHARS = 1_500;
/** The summary carried forward, and what the user said of themselves. */
const SUMMARY_CHARS = 2_000;
const ABOUT_CHARS = 1_000;
const TERMS_CHARS = 2_000;

/** How long each may answer: tokens. */
export const TOKENS = { part: 1_400, say: 250, end: 4_000, question: 500 };

export type Message = ChatMessage & { content: string };

export const empty = (): PartTake => ({ topic: "", gist: "", points: [], suggestions: [], summary: "", decisions: [], todos: [] });

/** What the user said about themselves and the words they use (settings). */
export type About = { me: string; terms: string };

/** The lines as the model reads them: who said each when known (a voice as
 * `called`), the user's own notes and marks named as such. */
export function transcript(lines: Line[], called: Told["called"] = (key) => key): string {
  return lines
    .map((l) =>
      l.kind === "note" ? `[${l.at}] (my note) ${l.text}`
      : l.kind === "mark" ? `[${l.at}] (I marked this as important) ${l.text}`
      : `[${l.at}] ${l.who === "me" ? "ME: " : l.speaker ? `${called(l.speaker)}: ` : l.who === "them" ? "THEM: " : ""}${l.text}`)
    .join("\n");
}

function context(about: About): string[] {
  const out: string[] = [];
  if (about.me.trim()) out.push(`About the user: ${clip(about.me.trim(), ABOUT_CHARS)}`);
  if (about.terms.trim()) out.push(`Names and terms in this meeting (speech recognition may mishear them; write them like this): ${clip(about.terms.trim(), TERMS_CHARS)}`);
  return out;
}

const BASE = (language: string) => [
  "You assist the user live in a meeting they are in, from its transcript (speech recognition: expect errors and homophones).",
  "Lines may start with who speaks: ME: (the user), a name, a numbered speaker whose name isn't known (told by voice, sometimes wrongly; write it as the transcript does, or by the name when what was said makes it plain) or THEM: (someone else, not the user; ME and THEM are marks, never words to write); unmarked lines are unknown. Lines marked (my note) or (I marked this as important) are the user's own: weigh them most.",
  `Write in ${language}. Be concrete, use the meeting's own names and numbers, no filler, no markdown.`,
];

/** What every read is told: the language to answer in, the user, and what
 * a voice goes by. */
export type Told = { language: string; about: About; called?: (key: string) => string };

const prompt = (told: Told, asked: string[]) => [...BASE(told.language), ...context(told.about), ...asked].join("\n");
const LINES = "Answer only lines, each starting with its tag, in this order:";
const summed = (summary: string) => (summary ? `Summary so far:\n${clip(summary, SUMMARY_CHARS)}\n\n` : "");
/** The newest of `text`, at most `max` characters. */
const newest = (text: string, max: number) => (text.length > max ? "…" + text.slice(-max) : text);
const suggested = (given: string[]) =>
  given.length ? `Already suggested to the user (never repeat or rephrase one; suggest something new or nothing):\n${given.map((g) => `- ${g}`).join("\n")}\n\n` : "";

/** A part of the meeting, as it goes. */
export function partMessages(told: Told, m: { summary: string; given: string[]; heard: string }): Message[] {
  return [
    {
      role: "system",
      content: prompt(told, [
        LINES,
        "TOPIC: a few words naming what the new transcript is about.",
        "GIST: what was said in the new transcript, in one or two sentences.",
        "DECISION: something settled in the new transcript, with its names, numbers and dates; not a proposal still open (no line when nothing was).",
        "TODO: an action item someone took on or was given in the new transcript, as \"who — what (when, if said)\" (no line when there is none).",
        "POINT: what is being discussed right now and where it stands (at most 4 lines).",
        "SAY: what the user could say next to move the discussion on: a question to ask, a point to make, a risk to raise; one sentence each, never repeating what the user just said (at most 3 lines).",
        "SUMMARY: the whole meeting so far in at most 5 sentences, on one line, carrying the previous summary forward.",
      ]),
    },
    { role: "user", content: `${summed(m.summary)}${suggested(m.given)}New transcript:\n${newest(m.heard, NEW_MAX)}` },
  ];
}

const WHY: Record<Trigger, string> = {
  question: "The others just asked something: the user needs an answer or a way to take it.",
  mention: "The others just named the user or something they care about.",
  mark: "The user marked this moment as important.",
};

/** Who speaks isn't known: the same, not put down to the others. */
const WHY_UNSURE: Record<Trigger, string> = {
  ...WHY,
  question: "Someone just asked something, and nobody has answered yet.",
  mention: "Someone just named the user or something they care about.",
};
const OWN =
  "One microphone hears the whole room, so the lines don't tell who speaks. First judge from the last words, what came before and what is known of the user who spoke them. When it was most likely the user themselves (asking the others, giving out work, introducing themselves), or it was put to someone else by name, nobody waits for the user: then answer only \"NONE\", and nothing else.";

/** Something to say at once, from the last words; `unsure` when their
 * speakers aren't known, and the model may find it was the user (NONE). */
export function sayMessages(told: Told, m: { why: Trigger; unsure: boolean; summary: string; given: string[]; heard: string }): Message[] {
  return [
    {
      role: "system",
      content: prompt(told, [
        (m.unsure ? WHY_UNSURE : WHY)[m.why],
        ...(m.unsure && m.why !== "mark" ? [OWN] : []),
        "Answer one or two lines, each \"SAY: \" and one short sentence the user can say aloud right now, about the last words. When the answer isn't known from the meeting, a way to take the question: what to check, by when, what to ask back. Never invent a fact.",
      ]),
    },
    { role: "user", content: `${summed(clip(m.summary, SUMMARY_CHARS / 2))}${suggested(m.given)}The last words:\n${newest(m.heard, SAY_CHARS)}` },
  ];
}

/** What the end reads: all that was said, or what the parts came to with
 * the user's notes and the last words, not yet in a part. */
export type Whole = { heard: string } | { summary: string; chapters: Chapter[]; mine: Line[]; heard: string };

/** The end: the whole meeting, with what was noted on the way. */
export function endMessages(told: Told, m: Whole, noted: { decisions: Noted[]; todos: Noted[] }): Message[] {
  const all = !("chapters" in m);
  const rows = [
    ...noted.decisions.map((n) => `[${n.at}] DECISION: ${n.text}`),
    ...noted.todos.map((n) => `[${n.at}] TODO: ${n.text}`),
  ];
  const before = rows.length ? `Noted during the meeting (some may say one thing twice, or have changed later):\n${fit(rows, NOTED_CHARS)}\n\n` : "";
  const heard = all
    ? `The whole transcript:\n${newest(m.heard, WHOLE_CHARS)}`
    : [
        summed(m.summary),
        m.chapters.length ? `The meeting's parts:\n${fit(m.chapters.map(chapterRow), PARTS_CHARS)}\n\n` : "",
        m.mine.length ? `The user's own notes and marks:\n${fit(m.mine.map((l) => transcript([l])), MINE_CHARS)}\n\n` : "",
        `The last words:\n${newest(m.heard, NEW_MAX) || "(nothing new)"}`,
      ].join("");
  return [
    {
      role: "system",
      content: prompt(told, [
        "The meeting is over: write it up. What was settled early counts as much as what was settled late; where something changed, only its last state holds.",
        LINES,
        "TOPIC: a few words naming the whole meeting.",
        "GIST: the meeting's outcome in one sentence.",
        "DECISION: something the meeting settled, with its names, numbers and dates: not what was only talked about, put off or left open (one line each, each thing once, at most 12 lines, a short meeting few).",
        "TODO: an action item someone took on or was given and still has to do, as \"who — what (when, if said)\": no general advice, nothing already done (one line each, each thing once, at most 20 lines).",
        "POINT: a question left open (at most 5 lines).",
        "SAY: a follow-up for the user after the meeting (at most 3 lines).",
        "SUMMARY: the whole meeting in at most 8 sentences, on one line.",
        ...(all ? [`PART: a chapter of the meeting as "mm:ss | topic | what was said in it, two or three sentences with its names and numbers": its start as the transcript has it, a new one where the topic changes, in order, together the whole meeting (at most ${CHAPTERS_MAX} lines, a short meeting 1 to 3).`] : []),
      ]),
    },
    { role: "user", content: `${before}${heard}` },
  ];
}

const chapterRow = (c: Chapter) =>
  `[${c.from}–${c.to}] ${c.take.topic}: ${c.take.gist}${c.take.points.length ? ` (${c.take.points.join("; ")})` : ""}`;

/** Chapters the end divides a meeting into, at most. */
export const CHAPTERS_MAX = 12;

/** The chapters in the end's answer, their times those of `lines` (what
 * was said, in order); null when it gave none that hold. */
export function chaptersOf(text: string, lines: Line[]): Chapter[] | null {
  const cuts: { i: number; topic: string; gist: string }[] = [];
  for (const raw of text.split("\n")) {
    const m = /^\s*[-*•]?\s*\**PART\**\s*[:：]\s*\[?(\d{1,4}(?::\d\d){1,2})\]?(?:\s*[-–—~]\s*\[?[\d:]+\]?)?\s*[|｜]\s*([^|｜]+)(?:[|｜](.*))?$/i.exec(raw);
    const from = m && msOf(m[1]);
    if (!m || from === null) continue;
    // Its first line at that time or after; the first chapter starts the meeting.
    const i = cuts.length ? lines.findIndex((l) => Math.floor(l.ms / 1000) * 1000 >= from) : 0;
    if (i < 0 || (cuts.length && i <= cuts[cuts.length - 1].i)) continue;
    cuts.push({ i, topic: m[2].trim(), gist: (m[3] ?? "").trim() });
    if (cuts.length === CHAPTERS_MAX) break;
  }
  if (!cuts.length || !lines.length) return null;
  return cuts.map((c, n) => ({
    from: lines[c.i].at,
    to: lines[(cuts[n + 1]?.i ?? lines.length) - 1].at,
    take: { topic: c.topic, gist: c.gist, points: [] },
  }));
}

/** A question about the meeting the user is in, with what was said before it. */
export function question(told: Told, summary: string, heard: string, q: string): Message[] {
  return [
    {
      role: "system",
      content: prompt(told, [
        "The user asks you something during the meeting. Answer in at most 4 short sentences they can read at a glance.",
        "Use the transcript first. When the answer is not in it, say so in a few words, then answer from what you know.",
      ]),
    },
    { role: "user", content: `${summed(summary)}Transcript, newest last:\n${newest(heard, ASK_CHARS) || "(nothing yet)"}\n\nQuestion: ${q}` },
  ];
}

const LISTS = { POINT: "points", SAY: "suggestions", DECISION: "decisions", TODO: "todos" } as const;
const ONES = { TOPIC: "topic", GIST: "gist", SUMMARY: "summary" } as const;

/** What the model has written so far, read as far as it goes (the last
 * line may be cut short); `done` when it is the whole answer. A JSON
 * object, as some models answer anyway, is read too. Null when the whole
 * answer has none of it. */
export function parse(text: string, done = true): PartTake | null {
  const trimmed = text.trim().replace(/^```[a-z]*\n?|```$/g, "").trim();
  if (trimmed.startsWith("{")) return done ? json(trimmed) : null;
  const take = empty();
  let any = false;
  for (const raw of text.split("\n")) {
    const m = /^\s*[-*•]?\s*\**(TOPIC|GIST|POINT|SAY|SUMMARY|DECISION|TODO)\**\s*[:：]\s*(.*)$/i.exec(raw);
    if (!m) continue;
    const value = m[2].trim();
    if (!value) continue;
    any = true;
    const tag = m[1].toUpperCase() as keyof typeof LISTS | keyof typeof ONES;
    if (tag in LISTS) take[LISTS[tag as keyof typeof LISTS]].push(value);
    else {
      const key = ONES[tag as keyof typeof ONES];
      take[key] = take[key] ? `${take[key]} ${value}` : value;
    }
  }
  return any || !done ? take : null;
}

function json(text: string): PartTake | null {
  const end = text.lastIndexOf("}");
  try {
    const o = JSON.parse(text.slice(0, end + 1));
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x: string) => x.trim()) : []);
    const one = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    if (typeof o.summary !== "string") return null;
    return {
      topic: one(o.topic), gist: one(o.gist), points: list(o.points), suggestions: list(o.suggestions), summary: one(o.summary),
      decisions: list(o.decisions), todos: list(o.todos),
    };
  } catch {
    return null;
  }
}

/** A host error's code (`ERR_NO_MODEL`), from the error or its message. */
export function errorCode(e: unknown): string | null {
  const err = e as { code?: unknown; message?: unknown } | null;
  if (typeof err?.code === "string" && err.code.startsWith("ERR_")) return err.code;
  return /^(ERR_[A-Z_]+):/.exec(String(err?.message ?? e))?.[1] ?? null;
}

/** An error's message without the code before it, as people read it. */
export function errorText(e: unknown): string {
  const err = e as { message?: unknown } | null;
  return String(err?.message ?? e).replace(/^ERR_[A-Z_]+:\s*/, "");
}

/** The model can't be used until the user sets it up: no model, no key, a key refused. */
export function needsSetup(e: unknown): boolean {
  const code = errorCode(e);
  return code === "ERR_NO_MODEL" || code === "ERR_NO_KEY" || / 40[13]\b/.test(String((e as { message?: unknown })?.message ?? ""));
}
