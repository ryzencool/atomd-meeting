import { expect, open, test } from "nsh/test";
import { fakeAtomd } from "./atomd/test";
import en from "./i18n/en.json";
import { needsSetup, NEW_MAX, parse, partMessages, question, transcript } from "./src/assist";
import { lineMd, linesOf, meetingMd, place, type Titles, type Written } from "./src/note";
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

const told = (language: string, me = "", terms = "") => ({ language, about: { me, terms } });

test("sends the summary so far, what was suggested, and no more than a read holds", () => {
  const [system, user] = partMessages(told("繁體中文"), { summary: "Earlier.", given: ["Ask who owns it"], heard: "x".repeat(NEW_MAX + 500) });
  expect(system.role).toBe("system");
  expect(system.content.includes("Write in 繁體中文")).toBe(true);
  expect(user.content.startsWith("Summary so far:\nEarlier.\n\nAlready suggested")).toBe(true);
  expect(user.content.includes("- Ask who owns it\n\nNew transcript:\n…")).toBe(true);
  expect(user.content.length < NEW_MAX + 300).toBe(true);
  // What the user said about themselves and their words.
  const [sys, msg] = question(told("English", "I run sales", "Acme"), "", "hi", "What SLA?");
  expect(sys.content.includes("About the user: I run sales")).toBe(true);
  expect(sys.content.includes("Acme")).toBe(true);
  expect(msg.content.endsWith("Question: What SLA?")).toBe(true);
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
  expect(transcript([{ ...lines[0], speaker: "1" }], (n) => `Speaker ${n}`)).toBe("[00:01] Speaker 1: Hello");
  expect(lineMd(lines[0], "")).toBe("- `00:01` Hello");
  expect(lineMd(lines[0], "Li")).toBe("- `00:01` **Li**：Hello");
  expect(lineMd(lines[2], "")) .toBe("- `00:03` ✎ budget");
});

test("writes the meeting into its note, tasks as tasks", () => {
  const start = meetingMd({ date: "2026-12-24", time: "14:30", app: "Zoom", title: "Meeting", transcript: "Transcript" });
  expect(start.startsWith("---\ndate: 2026-12-24\ntime: \"14:30\"\napp: \"Zoom\"\ntags: [meeting]\n---\n\n# Meeting 2026-12-24 14:30 · Zoom\n\n## Transcript\n")).toBe(true);
  const md = place(start, { ...WRITTEN, embed: "![[a.m4a]]" }, TITLES);
  expect(md.startsWith(start.slice(0, start.indexOf("## Transcript")))).toBe(true);
  expect(md.slice(md.indexOf("## "))).toBe("## Summary\n\n![[a.m4a]]\n\nWe agreed.\n\n### Decisions\n\n- Ship\n\n### Action items\n\n- [ ] Li — plan the launch\n\n## Parts\n\n### 00:00–05:00 Pricing\n\nDiscount agreed.\n\n- 10%\n\n## Mine\n\n- `01:00` ⭐ check\n\n## Questions\n\n**Q** `02:00` SLA?\n\n**A** 99.9%\n\n## Transcript\n\n");
});

const TITLES: Titles = {
  summary: ["Summary", "摘要"], parts: ["Parts", "章节"], mine: ["Mine"], answers: ["Questions"], transcript: ["Transcript", "转写"],
  me: ["Me", "我"], them: ["Them", "对方"], speaker: ["Speaker %{n}", "说话人 %{n}"],
};
const WRITTEN: Written = {
  embed: "", summary: "We agreed.", decisions: ["Ship"], todos: ["Li — plan the launch"], open: [], next: [],
  chapters: [{ from: "00:00", to: "05:00", take: { topic: "Pricing", gist: "Discount agreed.", points: ["10%"] } }],
  mine: [{ at: "01:00", ms: 60000, text: "check", kind: "mark" }],
  answers: [{ id: 1, at: "02:00", question: "SLA?", text: "99.9%", thinking: false }],
  words: { summary: "Summary", decisions: "Decisions", todos: "Action items", open: "Open", next: "Next", parts: "Parts", mine: "Mine", answers: "Questions", question: "Q", answer: "A", mark: "⭐", note: "✎" },
};

test("a meeting written again takes the place of what was there, and only that", () => {
  const said = "- `00:01` **Them**：Summary of $& and $1\n- `00:02` **Me**：ok\n";
  const before = "---\ndate: 2026-12-24\n---\n\n# Meeting\n\n## Agenda\n\nMine to keep.\n\n## 摘要\n\n![[a.m4a]]\n\nOld.\n\n### Tasks\n\n- [x] Li — plan the launch @done\n- [ ] Old one\n- [x] Call Bo\n\n## 章节\n\n### 00:00–00:02 Old\n\n## Mine\n\n- `00:01` ✎ edited by hand\n\n## Transcript\n\n" + said;
  const once = place(before, WRITTEN, TITLES);
  // Its own sections, audio, and the state of a task stay; the old summary and parts go.
  for (const kept of ["Mine to keep.", "![[a.m4a]]", "- [x] Li — plan the launch @done", "- [x] Call Bo", "edited by hand", "We agreed.", said]) expect(once.includes(kept)).toBe(true);
  for (const gone of ["摘要", "章节", "Old.", "Old one", "00:00–00:02 Old", "⭐ check"]) expect(once.includes(gone)).toBe(false);
  expect(place(once, WRITTEN, TITLES)).toBe(once);
  // One that atomd ended in the middle of: nothing above what was said yet.
  const bare = "# Meeting\n\n## Transcript\n\n" + said;
  const first = place(bare, WRITTEN, TITLES);
  expect(first.startsWith("# Meeting\n\n## Summary\n\nWe agreed.")).toBe(true);
  expect(first.endsWith("## Transcript\n\n" + said)).toBe(true);
  expect(place(first, WRITTEN, TITLES)).toBe(first);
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

// ------------------------------------------------------------ in atomd

const FILE = "Meetings/2026-12-24 14-30 Meeting.md";
/** atomd with a model: `reply` answers what it is sent, as a stream. */
function withModel(files: Record<string, string>, reply: (sent: string) => string, more: Record<string, unknown> = {}) {
  const sent: string[] = [];
  let id = 0;
  const waiting: { id: number; text: string }[] = [];
  const none = () => null;
  const atomd = fakeAtomd(files, {
    i18n: { en }, locale: "en",
    handlers: {
      "atomd.ai.chat": ({ messages }: { messages: { content: string }[] }) => {
        sent.push(messages[1].content);
        waiting.push({ id: ++id, text: reply(messages[1].content) });
        return { id };
      },
      "atomd.ai.cancel": none, "atomd.audio.listApps": () => [], "atomd.notifications.close": none, "atomd.notifications.show": none,
      "atomd.view.open": () => ({ leaf: "leaf-1" }), "atomd.view.popOut": none, "atomd.vault.setFrontmatter": none,
      "atomd.recording.listSources": () => ["mic", "both"],
      "atomd.recording.start": () => ({ session: 1, model: "m", source: "both" }),
      "atomd.recording.stop": () => ({ segments: [] }),
      ...more,
    } as never,
  });
  /** The model answers what it was sent. */
  const answer = async (app: Awaited<ReturnType<typeof open>>) => {
    for (const { id, text } of waiting.splice(0)) await app.host.send("atomd.ai.done", { id, text, model: "m" });
  };
  return { atomd, sent, answer };
}

const said = "## Transcript\n\n- `00:05` **Them**：We ship on March 12.\n- `00:09` **Me**：Agreed.\n";

test("summarizes again the meeting in the open file, once however often", async () => {
  const { atomd, sent, answer } = withModel({ [FILE]: "---\ndate: 2026-12-24\n---\n\n# Meeting\n\n" + said, "Other.md": "# Other\n\nText.\n" },
    () => "TOPIC: Launch\nDECISION: Ship on March 12\nTODO: Li — write the plan\nSUMMARY: The launch is set.\nPART: 00:05 | Date | March 12.");
  using app = await open("./App.tsx", { host: atomd.host });
  const run = async () => {
    await atomd.command(app, "meeting.resummarize", { path: FILE });
    await app.waitUntil(() => sent.length > 0);
    await answer(app);
    await app.waitUntil(() => atomd.notices.some((n) => JSON.stringify(n).includes("summarized again")));
    atomd.notices.length = sent.length = 0;
    return atomd.notes.get(FILE)!;
  };
  const once = await run();
  expect(once).toBe("---\ndate: 2026-12-24\n---\n\n# Meeting\n\n## Summary\n\nThe launch is set.\n\n### Decisions\n\n- Ship on March 12\n\n### Action items\n\n- [ ] Li — write the plan\n\n## Parts\n\n### 00:05–00:09 Date\n\nMarch 12.\n\n" + said);
  expect(await run()).toBe(once);
  // A file that is no meeting is left alone.
  await atomd.command(app, "meeting.resummarize", { path: "Other.md" });
  await app.waitUntil(() => atomd.notices.length > 0);
  expect(JSON.stringify(atomd.notices).includes("no meeting transcript")).toBe(true);
  expect([atomd.notes.get("Other.md"), sent.length]).toEqual(["# Other\n\nText.\n", 0]);
});

test("a meeting from its start to its file: a question answered at once, the end from all that was said", async () => {
  const { atomd, sent, answer } = withModel({}, (s) =>
    s.includes("The last words:") ? "SAY: Friday works for us" : s.includes("The whole transcript:")
      ? "TOPIC: Launch\nDECISION: Ship on March 12\nSUMMARY: The launch is set." : "TOPIC: Dates\nGIST: g\nSUMMARY: s");
  using app = await open("./App.tsx", { host: atomd.host, clock: {} });
  const cards = (kind: string) => atomd.panelPosts.map((p) => p.data as { kind: string; say?: { texts: string[] }; head?: { state: string } }).filter((d) => d.kind === kind);
  await atomd.command(app, "meeting.start");
  await app.waitUntil(() => cards("head").at(-1)?.head?.state === "recording");
  await app.host.send("atomd.voice.final", { session: 1, segment: { text: "Can you send the plan by Friday?", endMs: 5_000, from: "system" } });
  expect(sent.length).toBe(1);
  expect(sent[0].endsWith("[00:05] THEM: Can you send the plan by Friday?")).toBe(true);
  await answer(app);
  expect(cards("say").at(-1)?.say?.texts).toEqual(["Friday works for us"]);
  // The part, once it is due and nobody speaks.
  await app.clock!.runFor(25_000);
  expect(sent.length).toBe(2);
  expect(sent[1].includes("- Friday works for us\n\nNew transcript:")).toBe(true);
  await answer(app);
  await app.host.send("atomd.voice.final", { session: 1, segment: { text: "Yes, on Friday.", endMs: 32_000, from: "mic" } });
  await atomd.command(app, "meeting.stop");
  await app.waitUntil(() => sent.length === 3);
  expect(sent[2].includes("[00:05] THEM: Can you send the plan by Friday?\n[00:32] ME: Yes, on Friday.")).toBe(true);
  await answer(app);
  await app.waitUntil(() => cards("head").at(-1)?.head?.state === "idle");
  const [md] = [...atomd.notes.values()];
  expect(md.includes("## Summary\n\nThe launch is set.\n\n### Decisions\n\n- Ship on March 12\n\n## Parts\n\n### 00:05–00:05 Dates")).toBe(true);
  expect(md.includes("## Transcript\n\n- `00:05` Can you send the plan by Friday?\n- `00:32` **Me**：Yes, on Friday.\n")).toBe(true);
  expect(cards("say").at(-1)?.say?.texts).toEqual([]);
});

test("a file's speakers are read back: by number, by name, the user's own", () => {
  const md = "## 转写\n\n- `00:01` **说话人 2**：在吗\n- `00:03` **李雷**：在\n- `00:05` **我**：好\n- `00:07` 嗯\n- `00:08` **对方**：行\n";
  expect(linesOf(md, TITLES)!.map(({ who, speaker, text }) => [who, speaker, text])).toEqual([
    ["them", "2", "在吗"], ["them", "李雷", "在"], ["me", undefined, "好"], ["them", undefined, "嗯"], ["them", undefined, "行"],
  ]);
});

test("speakers told apart: live by their voices, after the meeting from its audio, by the names the user gives", async () => {
  const asked: unknown[] = [];
  const { atomd, sent, answer } = withModel({}, () => "TOPIC: Launch\nTODO: Speaker 2 — tests\nSUMMARY: Speaker 2 tests it, Speaker 21 no.", {
    "atomd.recording.stop": () => ({ segments: [], audio: { path: "recordings/a.m4a", size: 1, durationMs: 20_000 } }),
    "atomd.vault.attach": () => ({ path: "a.m4a", markdown: "![[a.m4a]]" }),
    "atomd.voice.transcribe": (data: unknown) => {
      asked.push(data);
      return { text: "", segments: [
        { startMs: 1_000, endMs: 4_000, text: "The build is ready for you.", speaker: "B" },
        { startMs: 4_200, endMs: 6_000, text: "Great, I will test it.", speaker: "C" },
        { startMs: 8_000, endMs: 9_500, text: "Thank you both.", speaker: "A" },
      ] };
    },
  });
  using app = await open("./App.tsx", { host: atomd.host, clock: {} });
  const posts = () => atomd.panelPosts.map((p) => p.data as { kind: string; head?: { state: string } });
  const file = () => [...atomd.notes.values()][0];
  await atomd.command(app, "meeting.start");
  await app.waitUntil(() => posts().filter((d) => d.kind === "head").at(-1)?.head?.state === "recording");
  // One line with two people in it, heard as one voice.
  await app.host.send("atomd.voice.final", { session: 1, segment: { text: "The build is ready for you. Great, I'll test it.", startMs: 1_500, endMs: 6_500, from: "system", speaker: "x" } });
  await app.host.send("atomd.voice.final", { session: 1, segment: { text: "Thank you both.", startMs: 8_400, endMs: 10_000, from: "mic", speaker: "x" } });
  await app.clock!.runFor(3_000);
  expect(file().includes("- `00:06` **Speaker 1**：The build is ready for you. Great, I'll test it.\n- `00:10` **Me**：Thank you both.\n")).toBe(true);
  await app.host.send("atomd.panel.message", { view: "card", data: { voice: "1", name: "Li" } });
  await app.waitUntil(() => file().includes("**Li**：The build"));
  sent.length = 0;
  await atomd.command(app, "meeting.stop");
  await app.waitUntil(() => sent.length > 0);
  expect(asked).toEqual([{ from: "recordings/a.m4a", speakers: true }]);
  expect(sent.at(-1)!.includes("Li: The build is ready for you.\n[00:06] Speaker 2: Great, I'll test it.\n[00:10] ME: Thank you both.")).toBe(true);
  await answer(app);
  await app.waitUntil(() => posts().filter((d) => d.kind === "head").at(-1)?.head?.state === "idle");
  expect(/- `00:0\d` \*\*Li\*\*：The build is ready for you\.\n- `00:06` \*\*Speaker 2\*\*：Great/.test(file())).toBe(true);
  // A name given afterwards goes for what the model wrote too.
  await app.host.send("atomd.panel.message", { view: "card", data: { voice: "2", name: "Han" } });
  await app.waitUntil(() => file().includes("**Han**：Great"));
  expect(file().includes("Han tests it, Speaker 21 no.") && file().includes("- [ ] Han — tests")).toBe(true);
});

test("speech recognition out of reach: the card says so, and the audio brings what was missed", async () => {
  const heard = [
    { startMs: 1_000, endMs: 4_000, text: "The build is ready for you.", speaker: "B" },
    { startMs: 20_000, endMs: 24_000, text: "Two customers reported a crash.", speaker: "B" },
    { startMs: 25_000, endMs: 27_000, text: "I will look into it today.", speaker: "A" },
    { startMs: 60_000, endMs: 62_000, text: "Thank you both.", speaker: "A" },
  ];
  for (const none of [false, true]) {
    const { atomd, sent, answer } = withModel({}, () => "SUMMARY: A crash.", {
      "atomd.recording.stop": () => ({ segments: [], audio: { path: "recordings/a.m4a", size: 1, durationMs: 62_000 } }),
      "atomd.vault.attach": () => ({ path: "a.m4a", markdown: "![[a.m4a]]" }),
      "atomd.voice.transcribe": () => ({ text: "", segments: heard }),
    });
    using app = await open("./App.tsx", { host: atomd.host, clock: {} });
    const heads = () => atomd.panelPosts.map((p) => p.data as { kind: string; head?: { state: string; deaf: boolean; quiet: boolean } }).filter((d) => d.kind === "head").map((d) => d.head!);
    const status = (elapsedMs: number, error: unknown) => app.host.send("atomd.recording.statusChanged", { session: 1, state: "recording", elapsedMs, level: 0.4, error });
    const final = (text: string, startMs: number, endMs: number, from: string) => app.host.send("atomd.voice.final", { session: 1, segment: { text, startMs, endMs, from } });
    await atomd.command(app, "meeting.start");
    await app.waitUntil(() => heads().at(-1)?.state === "recording");
    if (!none) await final("The build is ready for you.", 1_500, 4_500, "system");
    await status(18_000, { code: "ERR_PROVIDER", message: "Audio queue full" });
    await app.waitUntil(() => heads().at(-1)!.deaf);
    await status(30_000, null);
    await app.waitUntil(() => !heads().at(-1)!.deaf);
    if (!none) await final("Thank you both.", 60_400, 62_500, "mic");
    await app.clock!.runFor(3_000);
    await atomd.command(app, "meeting.stop");
    await app.waitUntil(() => sent.length > 0);
    await answer(app);
    await app.waitUntil(() => heads().at(-1)?.state === "idle");
    const lines = [...atomd.notes.values()][0].split("## Transcript\n")[1].trim().split("\n");
    expect(lines).toEqual(none
      ? ["- `00:04` **Speaker 1**：The build is ready for you.", "- `00:24` **Speaker 1**：Two customers reported a crash.", "- `00:27` **Speaker 2**：I will look into it today."]
      : ["- `00:04` **Speaker 1**：The build is ready for you.", "- `00:24` **Speaker 1**：Two customers reported a crash.", "- `00:27` **Me**：I will look into it today.", "- `01:02` **Me**：Thank you both."]);
  }
});
