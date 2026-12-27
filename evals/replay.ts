// Plays a meeting already written down to the reader that reads a live
// one (src/reader.ts, src/strategy.ts), on a clock of its own: what the
// strategy does over an hour is seen in a moment. The model is handed in:
// one of rules (`rules.ts`) in the tests, a real one from the command
// line (`run.mjs`). No atomd, no card.
import type { About, Message } from "../src/assist";
import type { Line, Say } from "../src/protocol";
import { type Read, Reader, type Reply, type Result } from "../src/reader";
import { type Pace, TICK_MS } from "../src/strategy";

/** Answers a read: its text, and how long it took. */
export type Answerer = (read: Read, messages: Message[]) => Promise<{ text: string; ms: number }>;

export type Seen = {
  read: Read;
  /** When it was sent, into the meeting (past its last line: the end). */
  at: number;
  /** Since the last word heard, when it was sent. */
  quiet: number;
  ms: number;
  /** Characters sent. */
  sent: number;
  /** Whole sentences only: no one was in the middle of a line. */
  clean: boolean;
  ok: boolean;
  text: string;
};

export type Report = {
  reads: Seen[];
  /** What to say, as the card showed it, and when. */
  says: { at: number; texts: string[] }[];
  ended: boolean;
  result: Result;
};

export type Options = { answer: Answerer; about?: About; pace?: Pace; language?: string };

/** How long a line took to say: about five characters of Chinese a second. */
const spoken = (text: string) => Math.max(600, [...text].reduce((ms, c) => ms + (/[\u3040-\u30ff\u3400-\u9fff]/.test(c) ? 200 : 65), 0));
/** A partial comes this often while someone speaks. */
const PARTIAL_MS = 400;

/** Lets everything waiting on nothing but promises run. */
async function settle() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

export async function replay(lines: Line[], options: Options): Promise<Report> {
  const { answer, about = { me: "", terms: "" }, pace = "normal", language = "简体中文" } = options;
  let now = 0, heard = 0;
  let speaking = false;
  const reads: Seen[] = [], says: Report["says"] = [];
  type Event = { at: number; run: () => void };
  // The meeting, by time, and the answers on their way: a few at most.
  const meeting: Event[] = [], answers: Event[] = [];
  // Real answers on their way: the clock stands still for them.
  const asking = new Set<Promise<unknown>>();

  const model = (read: Read, messages: Message[]): Reply => {
    const seen: Seen = {
      read, at: now, quiet: now - heard, ms: 0, sent: messages.reduce((n, m) => n + m.content.length, 0),
      clean: !speaking, ok: false, text: "",
    };
    reads.push(seen);
    const done = new Promise<string>((resolve, reject) => {
      const asked = answer(read, messages).then(
        ({ text, ms }) => answers.push({ at: now + ms, run: () => {
          Object.assign(seen, { ms, ok: true, text });
          resolve(text);
        } }),
        (e) => answers.push({ at: now + 500, run: () => {
          seen.text = String((e as Error)?.message ?? e);
          reject(e);
        } }),
      );
      asking.add(asked);
      void asked.finally(() => asking.delete(asked));
    });
    return { done, cancel: () => {} };
  };

  const reader = new Reader({
    now: () => now, told: () => ({ language, about }), pace: () => pace, model,
    shown: { part: () => {}, drop: () => {}, open: () => {}, say: (s: Say) => void (s.texts.length && says.push({ at: now, texts: s.texts })), outcome: () => {} },
  });

  let last = 0;
  for (const line of lines) {
    if (!line.kind) {
      const from = Math.max(last, line.ms - spoken(line.text));
      for (let at = from; at < line.ms; at += PARTIAL_MS) {
        meeting.push({ at, run: () => {
          speaking = true;
          heard = now;
          reader.hearing();
        } });
      }
    }
    meeting.push({ at: line.ms, run: () => {
      if (!line.kind) {
        speaking = false;
        heard = now;
      }
      reader.add(line);
    } });
    last = Math.max(last, line.ms);
  }
  for (let at = TICK_MS; at <= last; at += TICK_MS) meeting.push({ at, run: () => reader.step() });
  meeting.sort((a, b) => a.at - b.at);

  const answered = async () => {
    await settle();
    while (asking.size) {
      await Promise.all(asking);
      await settle();
    }
  };
  /** The next answer due by `at`, taken; false when none is. */
  const take = async (at: number) => {
    const next = answers.reduce<Event | null>((a, b) => (a && a.at <= b.at ? a : b), null);
    if (!next || next.at > at) return false;
    answers.splice(answers.indexOf(next), 1);
    now = Math.max(now, next.at);
    next.run();
    await answered();
    return true;
  };
  for (const event of meeting) {
    while (await take(event.at));
    now = event.at;
    const sent = reads.length;
    event.run();
    if (reads.length > sent) await answered();
  }
  // The meeting is over; what is still out is waited for.
  let ended: boolean | null = null;
  void reader.end().then((ok) => (ended = ok));
  await answered();
  while (ended === null && (await take(Infinity)));
  return { reads, says, ended: ended ?? false, result: reader.result() };
}

const time = (ms: number) => `${String(Math.floor(ms / 60_000)).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** The report as rows to read. */
export function show(r: Report): string {
  const rows = r.reads.map((x) =>
    `${time(x.at)}  ${x.read.padEnd(4)}  ${String(x.sent).padStart(6)} chars  ${(x.ms / 1000).toFixed(1).padStart(5)} s  quiet ${(x.quiet / 1000).toFixed(1)} s${x.clean ? "" : "  MID-LINE"}${x.ok ? "" : `  FAILED ${x.text}`}`);
  const says = r.says.map((s) => `${time(s.at)}  ${s.texts.join(" / ")}`);
  const { result: m } = r;
  const list = (title: string, items: string[]) => [`## ${title}`, ...items.map((x) => `- ${x}`)];
  return [
    "# Reads", ...rows, "", "# To say", ...says, "", `# Result (${r.ended ? "the end was read" : "the end failed"})`, m.topic, m.summary,
    ...list("Decisions", m.decisions), ...list("Action items", m.todos), ...list("Open", m.open),
    ...list("Chapters", m.chapters.map((c) => `${c.from}–${c.to} ${c.take.topic}: ${c.take.gist}`)),
  ].join("\n");
}
