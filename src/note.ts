// The meeting's note. It starts as its properties, a title and the
// heading of what is said, whose lines are added at the end as they come
// (`vault.append`: the note is never read back while it grows). At the
// end the meeting is written above that heading: the audio, the summary,
// decisions, who does what (tasks), open questions, follow-ups, the parts
// with their times, the user's own notes and marks, and the questions
// they asked. Later the lines can be read back (`linesOf`) and the meeting
// written anew in its place (`place`).

import { same } from "./memory";
import { keyIn } from "./speakers";
import { type Answer, type Chapter, type Line, msOf } from "./protocol";

/** The note a meeting starts as. */
export function meetingMd(m: { date: string; time: string; app: string | null; title: string; transcript: string }): string {
  const props = [
    "---",
    `date: ${m.date}`,
    `time: "${m.time}"`,
    ...(m.app ? [`app: ${JSON.stringify(m.app)}`] : []),
    "tags: [meeting]",
    "---",
  ].join("\n");
  const from = m.app ? ` · ${m.app}` : "";
  return `${props}\n\n# ${m.title} ${m.date} ${m.time}${from}\n\n## ${m.transcript}\n\n`;
}

/** One line of what is said, as the note writes it: `name` is who said it
 * (`""`: not told). */
export function lineMd(l: Line, name: string): string {
  const text = l.text.replace(/\s*\n\s*/g, " ");
  if (l.kind === "mark") return `- \`${l.at}\` ⭐ ${text}`;
  if (l.kind === "note") return `- \`${l.at}\` ✎ ${text}`;
  return `- \`${l.at}\` ${name ? `**${name}**：` : ""}${text}`;
}

/** The file with some of its lines as `rows` has them now. A line the
 * user edited is theirs. */
export const withRows = (md: string, rows: Map<string, string>) =>
  md.split("\n").map((row) => rows.get(row) ?? row).join("\n");

export type Written = {
  embed: string;
  summary: string;
  decisions: string[];
  todos: string[];
  open: string[];
  next: string[];
  chapters: Chapter[];
  mine: Line[];
  answers: Answer[];
  words: Record<"summary" | "decisions" | "todos" | "open" | "next" | "parts" | "mine" | "answers" | "question" | "answer" | "mark" | "note", string>;
};

const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");

/** The words the file's sections and speakers go by, in every language the
 * plugin speaks: a meeting may have been written in another. */
export type Titles = Record<"summary" | "parts" | "mine" | "answers" | "transcript" | "me" | "them" | "speaker", string[]>;

/** What the meeting came to, section by section. `tasks` are todos as the
 * file has them already, lines of their own. */
function sections(w: Written, tasks: (todo: string) => string, kept: string[]): { summary: string; parts: string; mine: string; answers: string } {
  const out: string[] = [];
  const top = [w.embed, w.summary].filter(Boolean).join("\n\n");
  out.push(`## ${w.words.summary}\n\n${top ? top + "\n\n" : ""}`);
  if (w.decisions.length) out.push(`### ${w.words.decisions}\n\n${list(w.decisions)}\n\n`);
  const todos = [...new Set([...w.todos.map(tasks), ...kept])];
  if (todos.length) out.push(`### ${w.words.todos}\n\n${todos.join("\n")}\n\n`);
  if (w.open.length) out.push(`### ${w.words.open}\n\n${list(w.open)}\n\n`);
  if (w.next.length) out.push(`### ${w.words.next}\n\n${list(w.next)}\n\n`);
  const chapters = w.chapters.map(({ from, to, take }) =>
    [`### ${from}–${to} ${take.topic}`.trimEnd(), take.gist, list(take.points)].filter(Boolean).join("\n\n"));
  const mine = w.mine.map((l) => `- \`${l.at}\` ${l.kind === "mark" ? w.words.mark : w.words.note} ${l.text}`);
  const answers = w.answers.map((a) => `**${w.words.question}** \`${a.at}\` ${a.question}\n\n**${w.words.answer}** ${a.text}`);
  return {
    summary: out.join(""),
    parts: chapters.length ? `## ${w.words.parts}\n\n${chapters.join("\n\n")}\n\n` : "",
    mine: mine.length ? `## ${w.words.mine}\n\n${mine.join("\n")}\n\n` : "",
    answers: answers.length ? `## ${w.words.answers}\n\n${answers.join("\n\n")}\n\n` : "",
  };
}

type Section = { title: string; text: string };

/** The file cut at its `##` headings: what is before the first (title ""),
 * then each with its heading. Put together again it is the file. */
function cut(md: string): Section[] {
  const out: Section[] = [{ title: "", text: "" }];
  let fence = false;
  for (const line of md.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (/^(```|~~~)/.test(line)) fence = !fence;
    const title = fence ? null : /^##\s+(.+?)\s*$/.exec(line)?.[1];
    if (title) out.push({ title, text: line });
    else out[out.length - 1].text += line;
  }
  return out;
}

const SAID = /^- `([\d:]+)`\s+(.*)$/;

/** Where what was said is: by its lines, else by its heading. */
function transcriptAt(all: Section[], titles: Titles): number {
  const named = (s: Section) => titles.transcript.includes(s.title);
  const lined = (s: Section) => SAID.test(s.text.split("\n").slice(1).find((l) => l.trim()) ?? "") && !titles.mine.includes(s.title);
  const both = all.findLastIndex((s) => named(s) && lined(s));
  if (both >= 0) return both;
  const i = all.findLastIndex(named);
  return i >= 0 ? i : all.findLastIndex((s) => !!s.title && lined(s));
}

/** What was said, read back from a meeting's file; null when it has none.
 * A speaker is a number (`说话人 1`) or the name the user gave. */
export function linesOf(md: string, titles: Titles): Line[] | null {
  const all = cut(md);
  const at = transcriptAt(all, titles);
  if (at < 0) return null;
  const lines: Line[] = [];
  for (const row of all[at].text.split("\n").slice(1)) {
    const m = SAID.exec(row);
    const ms = m && msOf(m[1]);
    if (!m || ms === null) {
      // A line the user broke in two.
      if (row.trim() && lines.length) lines[lines.length - 1].text += " " + row.trim();
      continue;
    }
    const line: Line = { at: m[1], ms, text: m[2].trim() };
    const own = /^(⭐|✎)\s*(.*)$/u.exec(line.text);
    const said = /^\*\*(.{1,40}?)\*\*\s*[：:]\s*(.*)$/.exec(line.text);
    if (own) Object.assign(line, { kind: own[1] === "⭐" ? "mark" : "note", text: own[2] });
    else if (said && titles.me.includes(said[1])) Object.assign(line, { who: "me", text: said[2] });
    else if (said && titles.them.includes(said[1])) Object.assign(line, { who: "them", text: said[2] });
    else if (said) Object.assign(line, { speaker: keyIn(said[1], titles.speaker), text: said[2] });
    if (line.text) lines.push(line);
  }
  // The user's own lines are told: the others are not theirs.
  if (lines.some((l) => l.who === "me")) for (const l of lines) if (!l.kind) l.who ??= "them";
  return lines.length ? lines : null;
}

/** The meeting's file with what it came to above what was said, in place
 * of what a read before wrote there: once, however often it is done. The
 * audio stays, tasks keep their state, and so do the user's notes, their
 * questions and any section of their own. */
export function place(md: string, w: Written, titles: Titles): string {
  const all = cut(md);
  const at = transcriptAt(all, titles);
  const end = at < 0 ? all.length : at;
  const above = all.slice(0, end), below = all.slice(end);
  const ours = (s: Section) => titles.summary.includes(s.title) || titles.parts.includes(s.title);
  const first = above.findIndex(ours);
  const before = above.filter(ours).flatMap((s) => s.text.split("\n"));
  const audio = before.filter((l) => /^!(\[\[.+\]\]|\[.*\]\(.+\))\s*$/.test(l));
  const old = before.flatMap((l) => {
    const m = /^\s*[-*] \[(.)\] (.*)$/.exec(l);
    return m ? [{ line: l.trim(), done: m[1] !== " ", text: m[2] }] : [];
  });
  const task = (todo: string) => old.find((o) => same(o.text, todo))?.line ?? `- [ ] ${todo}`;
  const done = old.filter((o) => o.done).map((o) => o.line);
  const s = sections({ ...w, embed: [...new Set([...audio, w.embed].filter(Boolean))].join("\n\n") }, task, done);
  const has = (names: string[]) => above.some((x) => names.includes(x.title));
  const text = s.summary + s.parts + (has(titles.mine) ? "" : s.mine) + (has(titles.answers) ? "" : s.answers);
  const i = first < 0 ? end : first;
  const join = (some: Section[]) => some.filter((x) => !ours(x)).map((x) => x.text).join("");
  const head = join(above.slice(0, i));
  return (head && !head.endsWith("\n\n") ? head.trimEnd() + "\n\n" : head) + text + join(above.slice(i)) + below.map((x) => x.text).join("");
}
