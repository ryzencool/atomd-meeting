import { expect, open, test } from "nsh/test";
import en from "../i18n/en.json";
import { head, type Part, type Show } from "../src/protocol";

const take = { topic: "Dates", gist: "The launch date.", points: ["March 12"], suggestions: ["From the part"], summary: "s", decisions: ["Noted on the way"], todos: [] };
const part = (id: number, final = false): Part => ({ id, lines: [{ at: "00:05", ms: 5_000, text: "Hello", who: "them" }], take, thinking: false, final });

const card = (width: number) => open("./Card.tsx", {
  width, height: 640, platform: "macos",
  host: {
    params: { locale: "en", i18n: { en }, view: "card", leaf: "L1", state: null },
    handlers: { "atomd.panel.post": null, "atomd.view.setHeader": null },
  },
});

test("what to say has one place, small or wide: the newest, whichever read brought it", async () => {
  for (const width of [380, 900]) {
    using app = await card(width);
    const show = (m: Show) => app.host.send("atomd.panel.message", { data: m });
    const texts = () => app.texts().join("\n");
    await show({ kind: "all", head: { ...head(), state: "recording" }, parts: [part(1)], open: [], say: { texts: [] }, answers: [], elapsedMs: 6_000, partial: { text: "" }, past: [] });
    expect(texts().includes("Dates")).toBe(true);
    // A part's own are shown there only, and what it noted waits for the end.
    for (const no of ["From the part", "You could say", "Noted on the way"]) expect([width, texts().includes(no)]).toEqual([width, false]);
    await show({ kind: "say", say: { texts: ["Friday works", "Ask who tests it"] } });
    expect(app.texts().filter((t) => t === "Friday works" || t === "Ask who tests it")).toEqual(["Friday works", "Ask who tests it"]);
    await show({ kind: "say", say: { texts: ["Two weeks is safer"] } });
    expect(texts().includes("Two weeks is safer") && !texts().includes("Friday works")).toBe(true);
    // The end: its follow-ups and decisions on its own card.
    await show({ kind: "say", say: { texts: [] } });
    await show({ kind: "part", part: part(2, true) });
    expect(texts().includes("You could say")).toBe(false);
    for (const yes of ["Follow-ups", "From the part", "Noted on the way"]) expect([width, texts().includes(yes)]).toEqual([width, true]);
  }
});
