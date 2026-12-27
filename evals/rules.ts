// A model of rules for the replay: it knows nothing but what it is sent,
// and answers in the lines asked for. A line of the transcript with a
// word of settling or taking on is a decision or an action item; a gist
// is the first words. It says whether something can still be known at the
// end, not how well a real model would put it.
import type { Read } from "../src/reader";
import type { Answerer } from "./replay";

export const SETTLED = /定了|就这么定|预算定|改到 \d|截止时间就是/;
export const TAKEN = /(李雷|韩梅|王芳|赵强|张伟).*(前|明天)/;

const spoken = (sent: string) => [...sent.matchAll(/^\[([\d:]+)\] (?:(?:ME|THEM): )?(?!DECISION|TODO)(.+)$/gm)].map((m) => ({ at: m[1], text: m[2] }));
const noted = (sent: string, tag: string) => [...sent.matchAll(new RegExp(`^\\[[\\d:]+\\] ${tag}: (.+)$`, "gm"))].map((m) => m[1]);

export function answerOf(read: Read, sent: string, count: number): string {
  // What was said, but not the parts' rows ("[00:01–01:00] …").
  const lines = spoken(sent.slice(sent.search(/^(New transcript|The whole transcript|The last words):/m)));
  if (read === "say") return `SAY: 建议 ${count}：${lines.at(-1)?.text.slice(0, 12) ?? ""}`;
  const decisions = [...noted(sent, "DECISION"), ...lines.filter((l) => SETTLED.test(l.text)).map((l) => l.text)];
  const todos = [...noted(sent, "TODO"), ...lines.filter((l) => TAKEN.test(l.text)).map((l) => l.text)];
  const out = [`TOPIC: ${lines[0]?.text.slice(0, 8) ?? "会议"}`, `GIST: ${lines[0]?.text.slice(0, 30) ?? ""}`];
  out.push(...[...new Set(decisions)].map((d) => `DECISION: ${d}`), ...[...new Set(todos)].map((d) => `TODO: ${d}`));
  out.push(`SAY: 跟进 ${count}`, `SUMMARY: 说了 ${lines.length} 句。`);
  if (sent.includes("The whole transcript:")) for (let i = 0; i < lines.length; i += 30) out.push(`PART: ${lines[i].at} | ${lines[i].text.slice(0, 8)} | ${lines[i].text}`);
  return out.join("\n");
}

/** The rules as a model answering in two seconds, the fast read in one. */
export function rules(): Answerer {
  let count = 0;
  return async (read, messages) => ({ text: answerOf(read, messages[1].content, ++count), ms: read === "say" ? 1_000 : 2_000 });
}
