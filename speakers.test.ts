import { expect, test } from "nsh/test";
import { clock, type Line, nobody } from "./src/protocol";
import { keyIn, missed, renamed, settle, spoken, Voices } from "./src/speakers";

const line = (from: number, ms: number, text: string, more: Partial<Line> = {}): Line => ({ at: clock(ms), ms, from, text, ...more });
const piece = (startMs: number, endMs: number, speaker: string, text: string) => ({ startMs, endMs, speaker, text });
/** Each line as it stands after: who, and what. */
const after = async (lines: Line[], heard: Parameters<typeof settle>[1], people = nobody(), sides = true) => {
  const to = await settle(lines, heard, people, sides);
  return lines.flatMap((l) => to.get(l) ?? [l]).map((l) => [l.speaker ?? l.who ?? "", l.text]);
};

test("a voice keeps its number, the user's microphone is the user", () => {
  const v = new Voices();
  expect([v.key("B"), v.key("A"), v.key("B")]).toEqual(["1", "2", "1"]);
  expect(spoken("me", "1", nobody())).toEqual({ who: "me" });
  expect(spoken("them", "1", nobody())).toEqual({ who: "them", speaker: "1" });
  // In a room nobody is the user until they say so.
  expect(spoken(undefined, "1", nobody(true))).toEqual({ who: undefined, speaker: "1" });
  const me = { ...nobody(true), me: "1" };
  expect([spoken(undefined, "1", me), spoken(undefined, "2", me)]).toEqual([{ who: "me" }, { who: "them", speaker: "2" }]);
});

test("lines without speakers get them by their words, though heard a little differently and later", async () => {
  expect(await after([
    line(1_800, 5_200, "我们下周三上线，张伟你那边测试要几天？", { who: "them" }),
    line(6_500, 8_800, "测试大概需要三天。", { who: "me" }),
    line(9_600, 14_000, "那就这么定了。好的，我来通知客户那边。", { who: "them" }),
  ], [
    piece(500, 4_000, "A", "我们下周三上线张伟你那边测试要几天"),
    piece(5_500, 7_700, "B", "测试大概需要3天"),
    piece(8_600, 10_100, "A", "那就这么定了"),
    piece(10_300, 13_000, "C", "好的，我来通知客户那边"),
  ])).toEqual([
    ["1", "我们下周三上线，张伟你那边测试要几天？"], ["me", "测试大概需要三天。"],
    ["1", "那就这么定了。"], ["2", "好的，我来通知客户那边。"],
  ]);
});

test("numbers and names the user has seen stay the same people's", async () => {
  const people = { ...nobody(), names: { 2: "李雷" } };
  expect(await after([
    line(0, 3_000, "接口文档今天更新完了", { who: "them", speaker: "2" }),
    line(3_000, 6_000, "前端明天可以开始联调", { who: "them", speaker: "2" }),
    line(6_000, 9_000, "后端的部署也没有问题", { who: "them", speaker: "2" }),
  ], [
    piece(0, 2_900, "X", "接口文档今天更新完了"), piece(3_000, 5_900, "Y", "前端明天可以开始联调"), piece(6_000, 8_900, "X", "后端的部署也没有问题"),
  ], people)).toEqual([["2", "接口文档今天更新完了"], ["1", "前端明天可以开始联调"], ["2", "后端的部署也没有问题"]]);
});

test("someone beside the user at their microphone is told; a slip or an echo of the others isn't", async () => {
  expect(await after([
    line(0, 3_000, "我先介绍一下这个季度的进展", { who: "me" }),
    line(3_000, 6_000, "这边补充一下预算的情况", { who: "me" }),
    line(6_000, 9_000, "收入比上个季度多了两成", { who: "them" }),
    line(9_000, 12_000, "那我们继续看下一页的内容", { who: "me" }),
  ], [
    piece(0, 2_900, "A", "我先介绍一下这个季度的进展"), piece(3_000, 5_900, "B", "这边补充一下预算的情况"),
    piece(6_000, 8_900, "C", "收入比上个季度多了两成"), piece(9_000, 9_900, "A", "那我们继续看"), piece(9_900, 11_900, "C", "下一页的内容"),
  ])).toEqual([["me", "我先介绍一下这个季度的进展"], ["1", "这边补充一下预算的情况"], ["2", "收入比上个季度多了两成"], ["me", "那我们继续看下一页的内容"]]);
});

test("a room: everybody by number, nobody when there is one voice; words are never lost or cut inside", async () => {
  const lines = [line(0, 6_000, "Could we ship it on Friday? Friday works for the team."), line(6_000, 7_000, "Unheard entirely")];
  const two = [piece(0, 2_500, "0", "Could we ship it on Friday?"), piece(2_600, 5_500, "1", "Friday works for the team.")];
  expect(await after(lines, two, nobody(true), false)).toEqual([["1", "Could we ship it on Friday?"], ["2", "Friday works for the team."], ["", "Unheard entirely"]]);
  expect((await settle(lines, [two[0]], nobody(true), false)).size).toBe(0);
  expect((await settle(lines, [], nobody(true), false)).size).toBe(0);
});

test("what the live model missed while it failed comes from the audio, once, as whoever said it", async () => {
  const lines = [
    line(1_000, 4_000, "我先说一下上线的时间安排", { who: "me" }),
    line(5_000, 8_000, "测试这边还需要三天", { who: "them", speaker: "1" }),
    line(60_000, 63_000, "那我们下周一再对一次", { who: "me" }),
  ];
  const heard = [
    piece(900, 3_900, "A", "我先说一下上线的时间安排"), piece(4_900, 7_900, "B", "测试这边还需要三天"),
    piece(20_000, 24_000, "B", "客户昨天反馈了两个新的问题"), piece(25_000, 28_000, "A", "这两个问题我来跟进处理"),
    piece(59_900, 62_900, "A", "那我们下周一再对一次"),
  ];
  const lost = missed(lines, heard, [{ from: 0, to: 40_000 }]);
  expect(lost.map((l) => l.text)).toEqual(["客户昨天反馈了两个新的问题", "这两个问题我来跟进处理"]);
  const to = await settle([...lines, ...lost], heard, nobody(), true);
  expect(lost.flatMap((l) => to.get(l) ?? [l]).map((l) => l.speaker ?? l.who)).toEqual(["1", "me"]);
  // Only part of a long piece: the sentences missed.
  const long = [piece(20_000, 30_000, "B", "客户昨天反馈了两个新的问题，都和登录有关系，我们先看第一个。")];
  expect(missed([line(20_500, 23_500, "客户昨天反馈了两个新的问题", { who: "them" })], long, [{ from: 0, to: 40_000 }]).map((l) => l.text)).toEqual(["都和登录有关系，我们先看第一个。"]);
  // Nothing is looked for where the live model heard.
  expect(missed(lines, heard, [])).toEqual([]);
  expect(missed(lines, heard, [{ from: 50_000, to: 70_000 }])).toEqual([]);
});

test("an hour of lines, each found where it was said", async () => {
  const words = "我们今天主要讨论一下新版本上线时间还有测试安排以及客户反馈的问题请大家依次说说自己的进展和风险";
  const text = (n: number) => Array.from({ length: 60 }, (_, i) => words[(i * 7 + n * 13) % words.length]).join("");
  const lines = Array.from({ length: 600 }, (_, n) => line(n * 6_000, n * 6_000 + 5_500, text(n), { who: "them" }));
  const heard = lines.map((l, n) => piece(l.from! - 500, l.ms - 500, String(n % 5), l.text));
  const to = await settle(lines, heard, nobody(), true);
  expect(to.size).toBe(600);
  expect([...to.values()].every((l) => l.length === 1)).toBe(true);
});

test("a name takes the place of a number, and is known again in a file", () => {
  expect(renamed("说话人 1 通知说话人1，说话人 12 测试", "说话人 1", "李雷")).toBe("李雷 通知李雷，说话人 12 测试");
  const autos = ["Speaker %{n}", "说话人 %{n}"];
  expect(["说话人 3", "Speaker 12", "李雷", "Speaker X"].map((n) => keyIn(n, autos))).toEqual(["3", "12", "李雷", "Speaker X"]);
});
