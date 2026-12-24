import { expect, test } from "nsh/test";
import { messages, needsSetup, NEW_MAX, parse, question, transcript } from "./src/assist";
import { lineMd, meetingMd, partsMd } from "./src/note";
import { clock, whoOf } from "./src/protocol";

test("reads the model's answer in lines, as it comes, or as JSON", () => {
  const answer = "TOPIC: Hiring\nGIST: Q3 hiring is next.\nSAY: Ask who owns hiring\n- POINT: Q3 hiring\nPOINT:  \n**SUMMARY**：Budget agreed.\n";
  expect(parse(answer)).toEqual({ topic: "Hiring", gist: "Q3 hiring is next.", summary: "Budget agreed.", points: ["Q3 hiring"], suggestions: ["Ask who owns hiring"], decisions: [], todos: [] });
  // The end's own lines.
  expect(parse("DECISION: Ship in May\nTODO: Li — draft the plan (Friday)\nSUMMARY: Done.")).toMatchObject({ decisions: ["Ship in May"], todos: ["Li — draft the plan (Friday)"] });
  // Cut short while it writes: what is there so far.
  expect(parse("TOPIC: Hir", false)?.topic).toBe("Hir");
  expect(parse('```json\n{"summary":" Budget agreed. ","points":["Q3 hiring",""," "],"suggestions":["Ask who owns it"]}\n```'))
    .toEqual({ topic: "", gist: "", summary: "Budget agreed.", points: ["Q3 hiring"], suggestions: ["Ask who owns it"], decisions: [], todos: [] });
  expect(parse("no answer here")).toBe(null);
  expect(parse('{"points":[]}')).toBe(null);
});

test("knows when the model needs setting up", () => {
  expect(needsSetup({ code: "ERR_NO_KEY" })).toBe(true);
  expect(needsSetup({ code: "ERR_PROVIDER", message: "ERR_PROVIDER: “Bailian” answered 401: no key" })).toBe(true);
  expect(needsSetup({ code: "ERR_PROVIDER", message: "answered 500" })).toBe(false);
});

test("sends the summary so far and only the newest of what was said", () => {
  const long = "x".repeat(NEW_MAX + 500);
  const [system, user] = messages("繁體中文", "Earlier.", long, false);
  expect(system.role).toBe("system");
  expect(system.content.includes("Write in 繁體中文")).toBe(true);
  expect(user.content.startsWith("Summary so far:\nEarlier.\n\nNew transcript:\n…")).toBe(true);
  expect(user.content.length < NEW_MAX + 200).toBe(true);
  expect(messages("English", "", "hi", true)[0].content.includes("action item")).toBe(true);
  // What the user said about themselves and their words, and the parts at the end.
  const [sys, msg] = messages("English", "", "hi", true, { me: "I run sales", terms: "Acme" }, "[00:00–01:00] Pricing: discount agreed");
  expect(sys.content.includes("About the user: I run sales")).toBe(true);
  expect(sys.content.includes("Acme")).toBe(true);
  expect(msg.content.includes("Pricing: discount agreed")).toBe(true);
  expect(question("English", "", "hi", "What SLA?")[1].content.endsWith("Question: What SLA?")).toBe(true);
});

test("tells who said what, and the user's own notes", () => {
  expect(whoOf("mic")).toBe("me");
  expect(whoOf("system")).toBe("them");
  expect(whoOf(undefined)).toBe(undefined);
  const lines = [
    { at: "00:01", ms: 1000, text: "Hello", who: "them" as const },
    { at: "00:02", ms: 2000, text: "Hi", who: "me" as const },
    { at: "00:03", ms: 3000, text: "budget", kind: "note" as const },
  ];
  expect(transcript(lines)).toBe("[00:01] THEM: Hello\n[00:02] ME: Hi\n[00:03] (my note) budget");
  const words = { me: () => "我", them: () => "对方" };
  expect(lineMd(lines[0], words)).toBe("- `00:01` **对方**：Hello");
  expect(lineMd(lines[2], words)).toBe("- `00:03` ✎ budget");
});

test("writes the meeting into its note, tasks as tasks", () => {
  const start = meetingMd({ date: "2026-12-24", time: "14:30", app: "Zoom", title: "Meeting", transcript: "Transcript" });
  expect(start.startsWith("---\ndate: 2026-12-24\ntime: \"14:30\"\napp: \"Zoom\"\ntags: [meeting]\n---\n\n# Meeting 2026-12-24 14:30 · Zoom\n\n## Transcript\n")).toBe(true);
  const take = { topic: "Pricing", gist: "Discount agreed.", points: ["10%"], suggestions: [], summary: "", decisions: [], todos: [] };
  const words = { summary: "Summary", decisions: "Decisions", todos: "Action items", open: "Open", next: "Next", parts: "Parts", mine: "Mine", answers: "Questions", question: "Q", answer: "A", mark: "⭐", note: "✎" };
  const md = partsMd({
    embed: "![[a.m4a]]", summary: "We agreed.", decisions: ["Ship"], todos: ["Li — plan"], open: [], next: [],
    chapters: [{ from: "00:00", to: "05:00", take }], mine: [{ at: "01:00", ms: 60000, text: "check", kind: "mark" }],
    answers: [{ id: 1, at: "02:00", question: "SLA?", text: "99.9%", thinking: false }], words,
  });
  expect(md).toBe("## Summary\n\n![[a.m4a]]\n\nWe agreed.\n\n### Decisions\n\n- Ship\n\n### Action items\n\n- [ ] Li — plan\n\n## Parts\n\n### 00:00–05:00 Pricing\n\nDiscount agreed.\n\n- 10%\n\n## Mine\n\n- `01:00` ⭐ check\n\n## Questions\n\n**Q** `02:00` SLA?\n\n**A** 99.9%\n\n");
});

test("shows the time", () => {
  expect(clock(65_000)).toBe("01:05");
  expect(clock(3_725_000)).toBe("1:02:05");
});

import { CALL_MS, Calls, listed, OVER_MS } from "./src/calls";

const app = (id: string, input: boolean, output: boolean) => ({ pid: 1, id, name: id.split(".").pop()!, input, output });

test("a call is an app taking the microphone and playing sound for a while", () => {
  const calls = new Calls((a) => listed("Music", a));
  calls.see([app("com.tencent.meeting", true, true), app("com.apple.Music", true, true), app("x.Dictate", true, false)], 0);
  expect(calls.started(CALL_MS - 1)).toBe(null);
  expect(calls.started(CALL_MS)).toEqual({ id: "com.tencent.meeting", name: "meeting" });
  // Said no: not asked again until its call ends and another starts.
  calls.decline("com.tencent.meeting");
  expect(calls.started(CALL_MS * 2)).toBe(null);
  calls.see([], CALL_MS * 2);
  calls.see([app("com.tencent.meeting", true, true)], CALL_MS * 3);
  expect(calls.started(CALL_MS * 4)?.id).toBe("com.tencent.meeting");
});

test("a call is over once no app has taken input for a while", () => {
  const calls = new Calls();
  calls.begin(0);
  calls.see([app("us.zoom.xos", true, true)], 1_000);
  expect(calls.over(1_000 + OVER_MS - 1)).toBe(false);
  calls.see([app("us.zoom.xos", false, true)], 5_000);
  expect(calls.over(1_000 + OVER_MS)).toBe(true);
});
