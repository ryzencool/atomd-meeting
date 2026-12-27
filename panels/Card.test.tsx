import { expect, open, test } from "nsh/test";
import en from "../i18n/en.json";
import { head, nobody, type Part, type Show } from "../src/protocol";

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
    await show({ kind: "all", head: { ...head(), state: "recording" }, parts: [part(1)], open: [], say: { texts: [] }, answers: [], elapsedMs: 6_000, partial: { text: "" }, past: [], people: nobody() });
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

test("a voice goes by its number until the user names it; in a room, it may be the user", async () => {
  for (const width of [380, 900]) {
    using app = await card(width);
    const show = (m: Show) => app.host.send("atomd.panel.message", { data: m });
    const open = [
      { at: "00:01", ms: 1_000, text: "Ready?", speaker: "1" }, { at: "00:02", ms: 2_000, text: "Hello?", speaker: "1" },
      { at: "00:03", ms: 3_000, text: "Yes.", speaker: "2" }, { at: "00:04", ms: 4_000, text: "Who knows." },
    ];
    await show({ kind: "all", head: { ...head(), state: "recording" }, parts: [], open, say: { texts: [] }, answers: [], elapsedMs: 6_000, partial: { text: "" }, past: [], people: nobody(true) });
    const named = (n: string) => app.texts().filter((t) => t === n).length;
    // Bubbles name a voice once while it goes on; rows name each line.
    expect([named("Speaker 1"), named("Speaker 2"), named("Them")]).toEqual([width < 560 ? 1 : 2, 1, 0]);
    await app.press("text:Speaker 2");
    await app.type("id:meeting-name", "Li Lei");
    await app.submit("id:meeting-name");
    expect(app.host.posts().at(-1)).toMatchObject({ data: { data: { voice: "2", name: "Li Lei" } } });
    await show({ kind: "people", people: { ...nobody(true), names: { 2: "Li Lei" } } });
    expect([named("Li Lei"), named("Speaker 2")]).toEqual([1, 0]);
    await app.press("text:Speaker 1 >> nth=0");
    await app.press("id:meeting-me");
    expect(app.host.posts().at(-1)).toMatchObject({ data: { data: { me: "1" } } });
    // Who speaks is put right on lines already shown.
    await show({ kind: "open", open: open.map((l) => (l.speaker === "1" ? { ...l, speaker: undefined, who: "me" as const } : l)) });
    expect(named("Speaker 1")).toBe(0);
  }
});
