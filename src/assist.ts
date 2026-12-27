// The model's part: it reads what was said since it last looked (a part of
// the meeting), with the summary so far, and gives that part a topic and a
// gist, the points being discussed, what the user could say, and the
// summary carried forward. At the end it reads the parts' takes and the
// user's own notes and writes the whole meeting: summary, decisions, who
// does what, open questions, follow-ups. It answers in lines, so the card
// fills in while it writes. What it is sent stays bounded however long
// the meeting: the summary, at most NEW_MAX characters of what is new, at
// most PARTS_CHARS of the parts' takes.

import type { ChatMessage } from "../atomd/api";
import type { Line, PartTake } from "./protocol";

export const NEW_MAX = 12_000;
/** The parts' takes the end reads, at most. */
export const PARTS_CHARS = 8_000;
/** What was said before a question, at most. */
export const ASK_CHARS = 8_000;

export const empty = (): PartTake => ({ topic: "", gist: "", points: [], suggestions: [], summary: "", decisions: [], todos: [] });

/** What the user said about themselves and the words they use (settings). */
export type About = { me: string; terms: string };

/** The lines as the model reads them: who said each when known, the user's
 * own notes and marks named as such. */
export function transcript(lines: Line[]): string {
  return lines
    .map((l) =>
      l.kind === "note" ? `[${l.at}] (my note) ${l.text}`
      : l.kind === "mark" ? `[${l.at}] (I marked this as important) ${l.text}`
      : `[${l.at}] ${l.who === "me" ? "ME: " : l.who === "them" ? "THEM: " : ""}${l.text}`)
    .join("\n");
}

function context(about: About): string[] {
  const out: string[] = [];
  if (about.me.trim()) out.push(`About the user: ${about.me.trim()}`);
  if (about.terms.trim()) out.push(`Names and terms in this meeting (speech recognition may mishear them; write them like this): ${about.terms.trim()}`);
  return out;
}

const BASE = (language: string) => [
  "You assist the user live in a meeting they are in, from its transcript (speech recognition: expect errors and homophones).",
  "Lines may start with ME: (the user) or THEM: (the others); unmarked lines are unknown. Lines marked (my note) or (I marked this as important) are the user's own: weigh them most.",
  `Write in ${language}. Be concrete, use the meeting's own names and numbers, no filler, no markdown.`,
];

export function messages(language: string, summary: string, heard: string, final: boolean, about: About = { me: "", terms: "" }, parts = ""): (ChatMessage & { content: string })[] {
  const fresh = heard.length > NEW_MAX ? "…" + heard.slice(-NEW_MAX) : heard;
  const tags = final
    ? [
        "TOPIC: a few words naming the whole meeting.",
        "GIST: the meeting's outcome in one sentence.",
        "DECISION: something decided (at most 8 lines).",
        "TODO: an action item as \"who — what (when, if said)\" (at most 10 lines).",
        "POINT: a question left open (at most 5 lines).",
        "SAY: a follow-up for the user after the meeting (at most 3 lines).",
        "SUMMARY: the whole meeting in at most 8 sentences, on one line.",
      ]
    : [
        "TOPIC: a few words naming what the new transcript is about.",
        "GIST: what was said in the new transcript, in one or two sentences.",
        "POINT: what is being discussed right now and where it stands (at most 4 lines).",
        "SAY: what the user could say next to move the discussion on: a question to ask, a point to make, a risk to raise; one sentence each, never repeating what the user just said (at most 3 lines).",
        "SUMMARY: the whole meeting so far in at most 5 sentences, on one line, carrying the previous summary forward.",
      ];
  const system = [...BASE(language), ...context(about), "Answer only lines, each starting with its tag, in this order:", ...tags].join("\n");
  const before = summary ? `Summary so far:\n${summary}\n\n` : "";
  const chapters = parts ? `The meeting's parts so far:\n${parts.length > PARTS_CHARS ? "…" + parts.slice(-PARTS_CHARS) : parts}\n\n` : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `${before}${chapters}New transcript:\n${fresh || "(nothing new)"}` },
  ];
}

/** A question about the meeting the user is in, with what was said before it. */
export function question(language: string, summary: string, heard: string, q: string, about: About = { me: "", terms: "" }): (ChatMessage & { content: string })[] {
  const recent = heard.length > ASK_CHARS ? "…" + heard.slice(-ASK_CHARS) : heard;
  const system = [
    ...BASE(language),
    ...context(about),
    "The user asks you something during the meeting. Answer in at most 4 short sentences they can read at a glance.",
    "Use the transcript first. When the answer is not in it, say so in a few words, then answer from what you know.",
  ].join("\n");
  const before = summary ? `Summary so far:\n${summary}\n\n` : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `${before}Transcript, newest last:\n${recent || "(nothing yet)"}\n\nQuestion: ${q}` },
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

/** The model can't be used until the user sets it up: no model, no key, a key refused. */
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

export function needsSetup(e: unknown): boolean {
  const code = errorCode(e);
  return code === "ERR_NO_MODEL" || code === "ERR_NO_KEY" || / 40[13]\b/.test(String((e as { message?: unknown })?.message ?? ""));
}
