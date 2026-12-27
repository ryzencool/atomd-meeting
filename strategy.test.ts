import { expect, test } from "nsh/test";
import { ABOUT, FACTS, LAUNCH, states } from "./evals/launch";
import { type Answerer, replay } from "./evals/replay";
import { rules } from "./evals/rules";
import { MINE_CHARS, NEW_MAX, NOTED_CHARS, PARTS_CHARS } from "./src/assist";
import { clock, type Line } from "./src/protocol";
import { HANG_MS, SAY_GAP_MS, Strategy } from "./src/strategy";

const due = (lines: Line[], at: number) => {
  const s = new Strategy();
  s.begin(0);
  for (const l of lines) {
    if (!l.kind) s.hearing(l.ms);
    s.heard(l, ["张伟"], l.ms);
  }
  return s.sayDue(at, "normal", null);
};
const line = (text: string, who?: Line["who"], ms = 0, kind?: Line["kind"]): Line => ({ at: clock(ms), ms, text, who, kind });

test("the others' question, the user's name and a mark call for something to say; the user's words don't", () => {
  expect(due([line("你觉得怎么样？", "them")], 0)).toBe("question");
  expect(due([line("这个让张伟来跟", "them")], 0)).toBe("mention");
  expect(due([line("这一刻", undefined, 0, "mark")], 0)).toBe("mark");
  expect(due([line("你觉得怎么样？", "me")], 0)).toBe(null);
  expect(due([line("你觉得怎么样？", undefined, 0, "note")], 0)).toBe(null);
  expect(due([line("这个下周再说", "them")], 0)).toBe(null);
});

test("one microphone for the room: a question calls once it hangs, not when someone takes it up", () => {
  const asked = line("接口文档什么时候能更新？", undefined, 1_000);
  expect(due([asked], 1_000)).toBe(null);
  expect(due([asked], 1_000 + HANG_MS)).toBe("question");
  expect(due([asked, line("嗯，我想想", undefined, 3_000)], 5_000)).toBe("question");
  expect(due([asked, line("我周三之前更新完，发到群里", undefined, 3_000)], 5_000)).toBe(null);
  // A mark is the user's, whoever speaks.
  expect(due([asked, line("这一刻", undefined, 1_100, "mark"), line("我周三之前更新完，发到群里", undefined, 3_000)], 3_000)).toBe("mark");
});

test("no more than one fast read in a while: the more pressing waits, what is past goes", () => {
  const s = new Strategy(), gap = SAY_GAP_MS.normal;
  s.begin(0);
  s.heard(line("你觉得怎么样？", "them"), [], 0);
  s.saying(0);
  s.heard(line("这一刻", undefined, 0, "mark"), [], 2_000);
  s.heard(line("什么时候能给？", "them"), [], 3_000);
  expect(s.sayDue(gap - 1, "normal", null)).toBe(null);
  expect(s.sayDue(gap, "normal", null)).toBe("mark");
  // One still out: it waits, but not for one that hangs.
  expect(s.sayDue(gap, "normal", gap - 5_000)).toBe(null);
  expect(s.sayDue(gap + 5_000, "normal", 0)).toBe("mark");
  expect(s.sayDue(60_000, "normal", null)).toBe(null);
});

test("what was settled early is there at the end, whether its read went well or not", async () => {
  const good = rules();
  const down: Answerer = async (read, m) => {
    if (read === "end") throw new Error("answered 500");
    return good(read, m);
  };
  for (const answer of [good, down]) {
    const r = await replay(LAUNCH, { answer, about: ABOUT });
    expect(r.ended).toBe(answer === good);
    expect(FACTS.filter((f) => !states(f.kind === "decision" ? r.result.decisions : r.result.todos, f)).map((f) => f.what)).toEqual([]);
    expect(r.reads.filter((x) => x.read === "part").every((x) => x.clean)).toBe(true);
  }
});

test("what is sent stays bounded for five hours of talk", async () => {
  const lines = Array.from({ length: 3_000 }, (_, i) => line(`第${i}句` + "话".repeat(45), i % 2 ? "me" : "them", (i + 1) * 6_000));
  const r = await replay(lines, { answer: rules(), about: ABOUT });
  const most = (read: string) => Math.max(...r.reads.filter((x) => x.read === read).map((x) => x.sent));
  expect(r.ended).toBe(true);
  expect(most("part") < NEW_MAX + 6_000).toBe(true);
  expect(most("say") < 6_000).toBe(true);
  expect(most("end") < PARTS_CHARS + NOTED_CHARS + MINE_CHARS + 6_000).toBe(true);
});
