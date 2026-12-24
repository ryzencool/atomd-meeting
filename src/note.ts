// The meeting's note. It starts as its properties, a title and the
// heading of what is said, whose lines are added at the end as they come
// (`vault.append`: the note is never read back while it grows). At the
// end the meeting is written above that heading: the audio, the summary,
// decisions, who does what (tasks), open questions, follow-ups, the parts
// with their times, the user's own notes and marks, and the questions
// they asked.

import type { Answer, Line, PartTake } from "./protocol";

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

/** One line of what is said, as the note writes it. */
export function lineMd(l: Line, words: { me: () => string; them: () => string }): string {
  const text = l.text.replace(/\s*\n\s*/g, " ");
  if (l.kind === "mark") return `- \`${l.at}\` ⭐ ${text}`;
  if (l.kind === "note") return `- \`${l.at}\` ✎ ${text}`;
  const who = l.who === "me" ? `**${words.me()}**：` : l.who === "them" ? `**${words.them()}**：` : "";
  return `- \`${l.at}\` ${who}${text}`;
}

export type Written = {
  embed: string;
  summary: string;
  decisions: string[];
  todos: string[];
  open: string[];
  next: string[];
  chapters: { from: string; to: string; take: PartTake }[];
  mine: Line[];
  answers: Answer[];
  words: Record<"summary" | "decisions" | "todos" | "open" | "next" | "parts" | "mine" | "answers" | "question" | "answer" | "mark" | "note", string>;
};

const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");

/** What the meeting came to, above what was said. */
export function partsMd(w: Written): string {
  const out: string[] = [];
  const top = [w.embed, w.summary].filter(Boolean).join("\n\n");
  out.push(`## ${w.words.summary}\n\n${top ? top + "\n\n" : ""}`);
  if (w.decisions.length) out.push(`### ${w.words.decisions}\n\n${list(w.decisions)}\n\n`);
  if (w.todos.length) out.push(`### ${w.words.todos}\n\n${w.todos.map((x) => `- [ ] ${x}`).join("\n")}\n\n`);
  if (w.open.length) out.push(`### ${w.words.open}\n\n${list(w.open)}\n\n`);
  if (w.next.length) out.push(`### ${w.words.next}\n\n${list(w.next)}\n\n`);
  if (w.chapters.length) {
    const parts = w.chapters.map(({ from, to, take }) => {
      const head = `### ${from}–${to} ${take.topic}`.trimEnd();
      return [head, take.gist, list(take.points)].filter(Boolean).join("\n\n");
    });
    out.push(`## ${w.words.parts}\n\n${parts.join("\n\n")}\n\n`);
  }
  if (w.mine.length) {
    const lines = w.mine.map((l) => `- \`${l.at}\` ${l.kind === "mark" ? w.words.mark : w.words.note} ${l.text}`);
    out.push(`## ${w.words.mine}\n\n${lines.join("\n")}\n\n`);
  }
  if (w.answers.length) {
    const qa = w.answers.map((a) => `**${w.words.question}** \`${a.at}\` ${a.question}\n\n**${w.words.answer}** ${a.text}`);
    out.push(`## ${w.words.answers}\n\n${qa.join("\n\n")}\n\n`);
  }
  return out.join("");
}
