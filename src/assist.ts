// The model's part: it reads what was said since it last looked (a part of
// the meeting), with the summary so far, and gives that part a topic and a
// gist, the points being discussed, what the user could say, and the
// summary carried forward. It answers in lines, so the card fills in while
// it writes. What it is sent stays bounded however long the meeting: the
// summary, and at most the newest NEW_MAX characters of what is new.

import type { ChatMessage } from "../atomd/api";
import type { PartTake } from "./protocol";

export const NEW_MAX = 12_000;

export const empty = (): PartTake => ({ topic: "", gist: "", points: [], suggestions: [], summary: "" });

export function messages(language: string, summary: string, heard: string, final: boolean): (ChatMessage & { content: string })[] {
  const fresh = heard.length > NEW_MAX ? "…" + heard.slice(-NEW_MAX) : heard;
  const system = [
    "You assist the user live in a meeting they are in, from its transcript (speech recognition: expect errors and homophones; speakers are not marked).",
    `Write in ${language}. Be concrete, use the meeting's own names and numbers, no filler, no markdown.`,
    "Answer only lines, each starting with its tag, in this order:",
    final
      ? "TOPIC: a few words naming the whole meeting."
      : "TOPIC: a few words naming what the new transcript is about.",
    final
      ? "GIST: the meeting's outcome in one sentence."
      : "GIST: what was said in the new transcript, in one or two sentences.",
    final
      ? "POINT: a decision, an open question or an action item (who, what) (at most 8 lines)."
      : "POINT: what is being discussed right now and where it stands (at most 4 lines).",
    final
      ? "SAY: a follow-up for the user after the meeting (at most 3 lines)."
      : "SAY: what the user could say next to move the discussion on: a question to ask, a point to make, a risk to raise; one sentence each (at most 3 lines).",
    "SUMMARY: the whole meeting so far in at most 5 sentences, on one line, carrying the previous summary forward.",
  ].join("\n");
  const before = summary ? `Summary so far:\n${summary}\n\n` : "";
  return [
    { role: "system", content: system },
    { role: "user", content: `${before}New transcript:\n${fresh || "(nothing new)"}` },
  ];
}

const LISTS = { POINT: "points", SAY: "suggestions" } as const;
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
    const m = /^\s*[-*•]?\s*\**(TOPIC|GIST|POINT|SAY|SUMMARY)\**\s*[:：]\s*(.*)$/i.exec(raw);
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
    return { topic: one(o.topic), gist: one(o.gist), points: list(o.points), suggestions: list(o.suggestions), summary: one(o.summary) };
  } catch {
    return null;
  }
}

/** The model can't be used until the user sets it up: no model, no key, a key refused. */
export function needsSetup(e: { code?: string; message?: string }): boolean {
  return e.code === "ERR_NO_MODEL" || e.code === "ERR_NO_KEY" || / 40[13]\b/.test(e.message ?? "");
}
