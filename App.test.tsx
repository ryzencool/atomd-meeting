import { expect, test } from "nsh/test";
import { messages, needsSetup, NEW_MAX, parse } from "./src/assist";
import { clock } from "./src/protocol";

test("reads the model's answer in lines, as it comes, or as JSON", () => {
  const answer = "TOPIC: Hiring\nGIST: Q3 hiring is next.\nSAY: Ask who owns hiring\n- POINT: Q3 hiring\nPOINT:  \n**SUMMARY**：Budget agreed.\n";
  expect(parse(answer)).toEqual({ topic: "Hiring", gist: "Q3 hiring is next.", summary: "Budget agreed.", points: ["Q3 hiring"], suggestions: ["Ask who owns hiring"] });
  // Cut short while it writes: what is there so far.
  expect(parse("TOPIC: Hir", false)?.topic).toBe("Hir");
  expect(parse('```json\n{"summary":" Budget agreed. ","points":["Q3 hiring",""," "],"suggestions":["Ask who owns it"]}\n```'))
    .toEqual({ topic: "", gist: "", summary: "Budget agreed.", points: ["Q3 hiring"], suggestions: ["Ask who owns it"] });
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
