// Reading a meeting: the lines come in, the strategy says when, the model
// reads, and what it made of them goes to the card and stays for the end.
// The plugin gives it the clock, the model and the card; the replay
// (evals/) gives it others, and re-summarizing a file a meeting already
// over. One slow read and one fast read are on at once at most, neither
// waiting for the other.
//
// Nothing here grows without end but the chapters (a few hundred bytes a
// part): what was said is kept whole only while the end can still read it
// whole.
import {
  chaptersOf, endMessages, type Message, needsSetup, NEW_MAX, parse, partMessages, SAY_CHARS, sayMessages, type Told, TOKENS,
  transcript, type Whole, WHOLE_CHARS,
} from "./assist";
import { clip, type Noted, remember, same } from "./memory";
import { type Chapter, type Line, type Part, PARTS_MAX, type PartTake, type Say } from "./protocol";
import { type Pace, Strategy, termsOf, type Trigger } from "./strategy";

/** What a read is for. */
export type Read = "part" | "say" | "end";

/** An answer on its way: `done` the whole of it. */
export type Reply = { done: Promise<string>; cancel(): void };
/** Asks the model; `onText` gets the answer so far as it is written. */
export type Model = (read: Read, messages: Message[], maxTokens: number, onText?: (soFar: string) => void) => Reply;

/** Told of what changed. */
export type Shown = {
  part(part: Part): void;
  drop(id: number): void;
  open(lines: Line[]): void;
  say(say: Say): void;
  /** A read went well (null), or how it failed. */
  outcome(error: unknown | null): void;
};

export type Deps = { now(): number; told(): Told; pace(): Pace; model: Model; shown: Shown };

/** What the meeting came to, for its file. */
export type Result = {
  topic: string; summary: string; decisions: string[]; todos: string[]; open: string[]; next: string[]; chapters: Chapter[];
};

/** Suggestions the model is told not to repeat. */
export const GIVEN_MAX = 12;
const GIVEN_CHARS = 120;
/** An answer to what was just asked stays this long: a part's suggestions
 * coming meanwhile go under it, */
export const SAY_KEEP_MS = 20_000;
/** no more than this many in all. */
const SAY_MAX = 4;
/** Lines kept for the fast read, at most (it reads SAY_CHARS of them). */
const RECENT_MAX = 40;
/** The last words the end takes as they are; more is a part of its own first. */
const LAST_CHARS = 1_500;

const size = (line: Line) => transcript([line]).length + 1;

/** An answer that isn't one, as the host's errors are told: by code. */
const noAnswer = () => Object.assign(new Error("ERR_ANSWER: the model didn't answer as asked"), { code: "ERR_ANSWER" });

export class Reader {
  /** The parts read, oldest first (the newest PARTS_MAX). */
  parts: Part[] = [];
  /** Every part's take. */
  chapters: Chapter[] = [];
  /** What was said since the model last read. */
  open: Line[] = [];
  say: Say = { texts: [] };
  /** The user's notes and marks. */
  mine: Line[] = [];
  /** The last lines said, newest last. */
  recent: Line[] = [];
  /** The whole meeting so far, as the model last put it. */
  summary = "";
  /** Not reading while the recording is paused. */
  paused = false;

  private strategy = new Strategy();
  private waiting = 0;
  private topic = "";
  private noted: { decisions: Noted[]; todos: Noted[] } = { decisions: [], todos: [] };
  /** All that was said, while the end can still read it. */
  private whole: Line[] | null = [];
  private wholeSize = 0;
  private reading: Promise<boolean> | null = null;
  private saying: { reply: Reply; since: number } | null = null;
  /** What the suggestions shown were made from: when. */
  private sayFrom = -Infinity;
  /** When the fast read's came. */
  private askedAt = -Infinity;
  private given: string[] = [];
  /** The model can't be used until the user sets it up. */
  private blocked = false;
  private over = false;
  private ending: { take: PartTake; chapters: Chapter[] | null } | null = null;
  private nextPart = 0;
  private terms: { me: string; list: string[] } = { me: "", list: [] };

  constructor(private deps: Deps) {
    this.strategy.begin(deps.now());
  }

  private text(lines: Line[]): string {
    return transcript(lines, this.deps.told().called);
  }

  /** Who said some lines is known now: each as `to` has it, wherever it is. */
  correct(to: Map<Line, Line[]>) {
    const put = (lines: Line[]) => lines.flatMap((l) => to.get(l) ?? [l]);
    this.whole &&= put(this.whole);
    this.recent = put(this.recent);
    for (const part of this.parts) part.lines = put(part.lines);
    this.open = put(this.open);
  }

  /** Something is being said, not final yet. */
  hearing() {
    this.strategy.hearing(this.deps.now());
  }

  /** A line of the meeting. */
  add(line: Line) {
    const now = this.deps.now();
    this.open = [...this.open, line];
    this.waiting += line.text.length;
    this.recent.push(line);
    if (this.recent.length > RECENT_MAX) this.recent.shift();
    if (this.whole) {
      this.wholeSize += size(line);
      if (this.wholeSize > WHOLE_CHARS) this.whole = null;
      else this.whole.push(line);
    }
    if (line.kind) this.mine.push(line);
    else this.strategy.hearing(now);
    const { me } = this.deps.told().about;
    if (me !== this.terms.me) this.terms = { me, list: termsOf(me) };
    this.strategy.heard(line, this.terms.list, now);
    this.deps.shown.open(this.open);
    this.step();
  }

  /** Starts what is due. */
  step() {
    if (this.over || this.paused || this.blocked) return;
    const now = this.deps.now(), pace = this.deps.pace();
    const why = this.strategy.sayDue(now, pace, this.saying?.since ?? null);
    if (why) void this.suggest(why);
    if (!this.reading && this.strategy.readDue(now, this.waiting, pace)) void this.read();
  }

  /** The user set the model up, or asks for a read now. */
  retry() {
    this.blocked = false;
    this.strategy.retry();
  }

  /** The slow read: the oldest of what waits becomes a part, its take
   * filling in as the model writes. Whether it went well. */
  read(): Promise<boolean> {
    this.reading ??= this.readPart().finally(() => (this.reading = null));
    return this.reading;
  }

  private async readPart(): Promise<boolean> {
    if (!this.open.length) return true;
    const from = this.deps.now();
    // No more than a read may hold; the rest is the next part's.
    let n = 0;
    for (let room = NEW_MAX; n < this.open.length && (room -= size(this.open[n])) >= 0; ) n++;
    const lines = this.open.slice(0, Math.max(1, n));
    this.strategy.reading(from);
    try {
      const { take } = await this.write("part", lines, partMessages(this.deps.told(), { summary: this.summary, given: this.given, heard: this.text(lines) }));
      this.strategy.readDone();
      this.summary = take.summary || this.summary;
      this.topic = take.topic || this.topic;
      const at = lines[0].at;
      this.chapters.push({ from: at, to: lines[lines.length - 1].at, take: { topic: take.topic, gist: take.gist, points: take.points } });
      for (const d of take.decisions) remember(this.noted.decisions, d, at);
      for (const d of take.todos) remember(this.noted.todos, d, at);
      this.offer("part", take.suggestions, from);
      return true;
    } catch (e) {
      this.strategy.readFailed(this.deps.now());
      this.blocked = needsSetup(e);
      this.deps.shown.outcome(e);
      return false;
    }
  }

  /** Has the model write the take of `lines`, on the card as it goes. A
   * failed one leaves no trace: its lines are new again. */
  private async write(read: "part" | "end", lines: Line[], messages: Message[]): Promise<{ take: PartTake; text: string }> {
    const { shown } = this.deps;
    const part: Part = { id: ++this.nextPart, lines, take: null, thinking: true, final: read === "end" };
    this.parts.push(part);
    for (const gone of this.parts.splice(0, Math.max(0, this.parts.length - PARTS_MAX))) shown.drop(gone.id);
    this.setOpen(this.open.slice(lines.length));
    shown.part(part);
    try {
      const reply = this.deps.model(read, messages, TOKENS[read], (soFar) => {
        part.take = parse(soFar, false);
        shown.part(part);
      });
      const text = await reply.done;
      const take = parse(text);
      if (!take) throw noAnswer();
      part.take = take;
      part.thinking = false;
      shown.part(part);
      shown.outcome(null);
      return { take, text };
    } catch (e) {
      this.parts = this.parts.filter((p) => p !== part);
      shown.drop(part.id);
      this.setOpen([...lines, ...this.open]);
      throw e;
    }
  }

  private setOpen(lines: Line[]) {
    this.open = lines;
    this.waiting = lines.reduce((sum, l) => sum + l.text.length, 0);
    this.deps.shown.open(lines);
  }

  /** The fast read: something to say about the last words. Failing, it
   * says nothing: the moment is past. */
  private async suggest(why: Trigger) {
    const from = this.deps.now();
    this.strategy.saying(from);
    // One out too long gives way.
    this.saying?.reply.cancel();
    const recent: Line[] = [];
    for (let i = this.recent.length - 1, room = SAY_CHARS; i >= 0 && (!recent.length || (room -= size(this.recent[i])) >= 0); i--) recent.unshift(this.recent[i]);
    const unsure = !recent.some((l) => l.who);
    const reply = this.deps.model("say", sayMessages(this.deps.told(), { why, unsure, summary: this.summary, given: this.given, heard: this.text(recent) }), TOKENS.say);
    const mine = { reply, since: from };
    this.saying = mine;
    try {
      const take = parse(await reply.done);
      const texts = (take?.suggestions ?? []).filter((t) => !/^none\W*$/i.test(t)).slice(0, 2);
      if (this.saying === mine) {
        if (texts.length) this.offer("say", texts, from);
        else this.strategy.unsaid();
      }
    } catch (e) {
      if (this.saying === mine && needsSetup(e)) {
        this.blocked = true;
        this.deps.shown.outcome(e);
      }
    }
    if (this.saying !== mine) return;
    this.saying = null;
    this.step();
  }

  /** Suggestions made from what was said until `from`: shown when they are
   * new and nothing later shows, in place of those before. */
  private offer(read: "part" | "say", texts: string[], from: number) {
    if (this.over || from < this.sayFrom) return;
    const fresh = texts.filter((t, i) => ![...this.given, ...texts.slice(0, i)].some((g) => same(g, clip(t, GIVEN_CHARS))));
    if (!fresh.length) return;
    this.sayFrom = from;
    this.given = [...this.given, ...fresh.map((t) => clip(t, GIVEN_CHARS))].slice(-GIVEN_MAX);
    const now = this.deps.now();
    const keep = read === "part" && now - this.askedAt < SAY_KEEP_MS ? this.say.texts : [];
    if (read === "say") this.askedAt = now;
    this.say = { texts: [...keep, ...fresh].slice(0, SAY_MAX) };
    this.deps.shown.say(this.say);
  }

  /** The meeting is over: the whole of it read once. False when that
   * failed; what the parts came to stands then (`result`). */
  async end(): Promise<boolean> {
    this.over = true;
    this.saying?.reply.cancel();
    this.saying = null;
    this.say = { texts: [] };
    this.deps.shown.say(this.say);
    await this.reading;
    if (!this.open.length && !this.chapters.length) return true;
    if (this.blocked) return false;
    if (this.whole) {
      // A microphone's lines come a little late: in the order they were said.
      const lines = [...this.whole].sort((a, b) => a.ms - b.ms);
      const done = await this.finish({ heard: this.text(lines) }, lines);
      if (done || this.blocked) return done;
    }
    // Too long for one read, or refused as such: in parts, then what they came to.
    while (this.open.reduce((sum, l) => sum + size(l), 0) > LAST_CHARS) if (!(await this.read())) return false;
    return this.finish({ summary: this.summary, chapters: this.chapters, mine: this.mine, heard: this.text(this.open) }, null);
  }

  private async finish(whole: Whole, lines: Line[] | null): Promise<boolean> {
    try {
      const { take, text } = await this.write("end", this.open, endMessages(this.deps.told(), whole, this.noted));
      this.ending = { take, chapters: lines && chaptersOf(text, lines) };
      return true;
    } catch (e) {
      this.blocked = needsSetup(e);
      this.deps.shown.outcome(e);
      return false;
    }
  }

  /** What the meeting came to: the end's word, else what the parts did. */
  result(): Result {
    const end = this.ending?.take;
    return {
      topic: end?.topic || this.topic,
      summary: end?.summary || this.summary,
      decisions: end ? end.decisions : this.noted.decisions.map((n) => n.text),
      todos: end ? end.todos : this.noted.todos.map((n) => n.text),
      open: end?.points ?? [],
      next: end?.suggestions ?? [],
      chapters: this.ending?.chapters ?? this.chapters,
    };
  }
}
