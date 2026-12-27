// Who speaks. In a call the user is their microphone, and the others are
// told apart by their voices, when the model that hears them can; a
// microphone in a room hears everybody. A voice goes by a number until the
// user gives it a name (`People`, protocol.ts).
//
// Heard live, a voice is judged from a few seconds. Once the meeting is
// over its audio is read again whole, and `settle` puts the lines right:
// the words stay as they were written, those the two readings share tell
// whose they are, and a line with two people in it is cut in two.
import { clock, type Line, type People, VOICE } from "./protocol";

/** A piece of the audio read again. */
export type Heard = { startMs?: number; endMs?: number; text: string; speaker?: string };

/** The model's own labels (`A`, `0`) as this meeting's numbers, in the
 * order they are first heard. */
export class Voices {
  private keys = new Map<string, string>();

  key(label: string): string {
    let key = this.keys.get(label);
    if (!key) this.keys.set(label, (key = String(this.keys.size + 1)));
    return key;
  }
}

/** Who said a line of `side` in the voice `speaker`. */
export function spoken(side: Line["who"], speaker: string | undefined, people: People): Pick<Line, "who" | "speaker"> {
  if (side === "me" || (speaker && speaker === people.me)) return { who: "me" };
  const who = side ?? (speaker && people.me ? "them" : undefined);
  return speaker ? { who, speaker } : { who };
}

/** The times of the two readings are this far apart, at most: a line's are
 * when its words were first and last heard, not when they were said. */
const SLACK_MS = 4_000;
/** Letters of the audio's reading a line is held against, at most. */
const NEAR_MAX = 1_500;
/** Fewer letters in a row than this in another voice are a slip. */
const RUN_MIN = 4;
/** A line is known by its words when this share of them is found. */
const FOUND = 0.4;
/** Said by the user's microphone in another voice: someone beside them,
 * when it is at least this long and that voice is hardly heard elsewhere. */
const BESIDE_MIN = 8;
const BESIDE = 0.75;

const LETTER = /[\p{L}\p{N}]/u;
const SPACED = /[\p{Script=Latin}\p{N}]/u;

/** The letters of `text`, lower case, and where each is. */
function letters(text: string): { chars: string[]; at: number[] } {
  const chars: string[] = [], at: number[] = [];
  let i = 0;
  for (const c of text) {
    if (LETTER.test(c)) {
      chars.push(c.toLowerCase());
      at.push(i);
    }
    i += c.length;
  }
  return { chars, at };
}

/** For each letter of `a`, the one of `b` it is, or -1: the most of them,
 * in order, those next to each other first. */
function align(a: string[], b: string[]): Int32Array {
  const w = b.length + 1;
  const best = new Int32Array((a.length + 1) * w), run = new Int32Array((a.length + 1) * w);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const at = i * w + j, before = at - w - 1;
      if (a[i - 1] === b[j - 1]) run[at] = Math.max(best[before] + 1, run[before] ? run[before] + 3 : 0);
      best[at] = Math.max(run[at], best[at - w], best[at - 1]);
    }
  }
  const to = new Int32Array(a.length).fill(-1);
  for (let i = a.length, j = b.length, held = false; i > 0 && j > 0; ) {
    const at = i * w + j;
    if (run[at] && (held || run[at] === best[at])) {
      to[i - 1] = j - 1;
      held = run[at - w - 1] > 0 && run[at] === run[at - w - 1] + 3;
      i--, j--;
    } else if (best[at - 1] === best[at]) j--;
    else i--;
  }
  return to;
}

/** A stretch of a line in one voice: from which letter of its text. */
type Run = { voice: string; from: number; size: number };

/** The voices of `line` by the audio's reading, in order; null when its
 * words aren't in it. */
/** Where the letters `mine` are in `chars` (-1: not there), and how many. */
function matched(mine: string[], chars: string[]): { to: Int32Array; found: number } {
  const to = align(mine, chars);
  // A letter or two found alone say nothing: any words share those.
  let found = 0;
  for (let i = 0; i < to.length; ) {
    let end = i + 1;
    if (to[i] >= 0) while (end < to.length && to[end] === to[end - 1] + 1) end++;
    if (to[i] >= 0 && end - i >= Math.min(to.length, SPACED.test(mine[i]) ? 3 : 2)) found += end - i;
    else to.fill(-1, i, end);
    i = end;
  }
  return { to, found };
}

/** The sentences of a piece, each about when it was said. */
function sentences(s: Heard): { from: number; ms: number; text: string }[] {
  const { startMs: from, endMs: to, text } = s;
  if (from === undefined || to === undefined) return [];
  let at = 0;
  return (text.match(/[^，。！？；,.!?;]*[，。！？；,.!?;\s]+|.+$/gu) ?? []).map((part) => {
    const start = at;
    at += part.length;
    const when = (n: number) => Math.round(from + ((to - from) * n) / text.length);
    return { from: when(start), ms: when(at), text: part };
  });
}

/** What the audio has and `lines` don't, said within one of `gaps` (while
 * the live model failed): as lines in their order, whose isn't known yet. */
export function missed(lines: Line[], heard: Heard[], gaps: { from: number; to: number }[]): Line[] {
  const said = lines.filter((l) => !l.kind), out: Line[] = [];
  for (const s of [...heard].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))) {
    let last: Line | null = null;
    for (const { from, ms, text } of sentences(s)) {
      const mine = letters(text).chars;
      if (!mine.length) continue;
      const near = said.filter((l) => l.ms >= from - SLACK_MS && (l.from ?? l.ms) <= ms + SLACK_MS);
      const lost = gaps.some((g) => from < g.to && ms > g.from) &&
        matched(mine, near.flatMap((l) => letters(l.text).chars).slice(0, NEAR_MAX)).found < mine.length * FOUND;
      if (!lost) last = null;
      else if (last) Object.assign(last, { at: clock(ms), ms, text: last.text + text });
      else out.push((last = { at: clock(ms), ms, from, text }));
    }
  }
  // A word or two alone is a word heard differently, not one missed.
  return out.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => letters(l.text).chars.length >= RUN_MIN);
}

function runsOf(line: Line, near: Heard[]): Run[] | null {
  const mine = letters(line.text);
  if (!mine.chars.length) return null;
  const chars: string[] = [], voices: string[] = [];
  for (const s of near) for (const c of letters(s.text).chars) {
    if (chars.length >= NEAR_MAX) break;
    chars.push(c);
    voices.push(s.speaker!);
  }
  const { to, found } = matched(mine.chars, chars);
  if (found < mine.chars.length * FOUND) return byTime(line, near, mine.chars.length);
  // A word only one reading has goes with the one before it.
  let last = voices[to.find((j) => j >= 0)!];
  let runs: Run[] = [];
  mine.chars.forEach((_, i) => {
    if (to[i] >= 0) last = voices[to[i]];
    const run = runs[runs.length - 1];
    if (run?.voice === last) run.size++;
    else runs.push({ voice: last, from: mine.at[i], size: 1 });
  });
  // Slips go to the voice around them, the smallest first.
  while (runs.length > 1) {
    const i = runs.reduce((min, r, n) => (r.size < runs[min].size ? n : min), 0);
    if (runs[i].size >= RUN_MIN) break;
    const into = i ? i - 1 : 1;
    runs[into] = { voice: runs[into].voice, from: Math.min(runs[into].from, runs[i].from), size: runs[into].size + runs[i].size };
    runs.splice(i, 1);
    runs = joined(runs);
  }
  // A word with spaces around it isn't cut.
  for (const run of runs.slice(1)) while (run.from && SPACED.test(line.text[run.from]) && SPACED.test(line.text[run.from - 1])) run.from--;
  return runs.filter((r, i) => !runs[i + 1] || r.from < runs[i + 1].from);
}

const joined = (runs: Run[]) => runs.reduce<Run[]>((out, r) => {
  const last = out[out.length - 1];
  if (last?.voice === r.voice) last.size += r.size;
  else out.push({ ...r });
  return out;
}, []);

/** Heard too differently to tell by its words: whoever spoke most then. */
function byTime(line: Line, near: Heard[], size: number): Run[] | null {
  if (size < RUN_MIN) return null;
  const spoke = new Map<string, number>();
  for (const s of near) {
    const ms = Math.min(s.endMs!, line.ms) - Math.max(s.startMs!, line.from ?? line.ms - 1_000);
    if (ms > 0) spoke.set(s.speaker!, (spoke.get(s.speaker!) ?? 0) + ms);
  }
  const most = [...spoke].sort((a, b) => b[1] - a[1])[0];
  return most ? [{ voice: most[0], from: 0, size }] : null;
}

/** The lines whose speakers were wrong or not known, each as it should be:
 * itself with its speaker, or cut where the voice changes. `lines` as they
 * were written, `heard` the audio read again; `sides`: the user's words
 * and the others' were recorded apart. A number the user has seen stays
 * the same person's. */
export async function settle(lines: Line[], heard: Heard[], people: People, sides: boolean, breath: () => Promise<unknown> = async () => {}): Promise<Map<Line, Line[]>> {
  const said = lines.filter((l) => !l.kind);
  const pieces = heard.filter((s) => s.speaker && s.startMs !== undefined && s.endMs !== undefined).sort((a, b) => a.startMs! - b.startMs!);
  const out = new Map<Line, Line[]>();
  // One voice in a room: nobody to tell apart.
  if (!sides && new Set(pieces.map((s) => s.speaker)).size < 2) return out;

  const runs = new Map<Line, Run[]>();
  for (const [n, line] of said.entries()) {
    const from = (line.from ?? line.ms) - SLACK_MS, to = line.ms + SLACK_MS;
    const near = pieces.filter((s) => s.endMs! >= from && s.startMs! <= to);
    const found = near.length ? runsOf(line, near) : null;
    if (found) runs.set(line, found);
    if (n % 8 === 7) await breath();
  }

  // The user's voice: the one most heard in their own lines.
  const all = new Map<string, number>(), own = new Map<string, number>(), as = new Map<string, Map<string, number>>();
  const plus = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  for (const [line, found] of runs) for (const r of found) {
    plus(all, r.voice, r.size);
    if (line.who === "me") plus(own, r.voice, r.size);
    if (line.speaker) plus(as.get(r.voice) ?? as.set(r.voice, new Map()).get(r.voice)!, line.speaker, r.size);
  }
  const user = [...own].sort((a, b) => b[1] - a[1])[0]?.[0];
  const beside = (voice: string) => (own.get(voice) ?? 0) >= all.get(voice)! * BESIDE;

  // The number each voice already goes by, the surest first; else the next.
  const keys = new Map<string, string>();
  const taken = new Set(Object.keys(people.names));
  const before = [...as].flatMap(([voice, by]) => [...by].map(([key, n]) => ({ voice, key, n }))).sort((a, b) => b.n - a.n);
  const given = new Set<string>();
  for (const { voice, key } of before) {
    if (voice === user || keys.has(voice) || given.has(key)) continue;
    keys.set(voice, key);
    given.add(key);
  }
  const keyOf = (voice: string) => {
    let key = keys.get(voice);
    for (let n = 1; !key; n++) if (!given.has(String(n)) && !taken.has(String(n))) key = String(n);
    keys.set(voice, key);
    given.add(key);
    return key;
  };

  for (const line of said) {
    const found = runs.get(line);
    if (!found) continue;
    const mine = sides && line.who === "me", theirs = sides && line.who === "them";
    // What each stretch is; one that can't be so goes with its neighbour.
    let is = found.map((r) => ({
      ...r,
      who: mine ? (r.voice !== user && r.size >= BESIDE_MIN && beside(r.voice) ? spoken("them", keyOf(r.voice), people) : { who: "me" as const })
        : r.voice === user ? (theirs ? null : { who: "me" as const })
        : spoken(theirs ? "them" : user ? "them" : undefined, keyOf(r.voice), people),
    }));
    if (is.every((r) => !r.who)) continue;
    is = is.map((r, i) => (r.who ? r : { ...r, who: (is.slice(0, i).findLast((x) => x.who) ?? is.find((x) => x.who))!.who }));
    const cuts = is.filter((r, i) => !i || r.who!.who !== is[i - 1].who!.who || r.who!.speaker !== is[i - 1].who!.speaker);
    if (cuts.length === 1 && cuts[0].who!.who === line.who && cuts[0].who!.speaker === line.speaker) continue;
    const from = line.from ?? line.ms, share = (at: number) => Math.round(from + ((line.ms - from) * at) / line.text.length);
    const { who: _, speaker: __, ...rest } = line;
    out.set(line, cuts.map((r, i) => {
      const start = i ? r.from : 0, end = cuts[i + 1]?.from ?? line.text.length;
      const ms = i === cuts.length - 1 ? line.ms : share(end);
      return { ...rest, at: clock(ms), ms, from: share(start), text: line.text.slice(start, end).trim(), ...r.who! };
    }));
  }
  return out;
}

/** A voice's automatic name (`说话人 1`) as `name` in `text`. */
export function renamed(text: string, auto: string, name: string): string {
  const words = auto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*");
  return text.replace(new RegExp(`${words}(?!\\d)`, "g"), () => name);
}

/** The key a name in a file stands for: the number of `说话人 3` (as any
 * of `autos` puts it, `%{n}` its number), else the name itself. */
export function keyIn(name: string, autos: string[]): string {
  for (const auto of autos) {
    const [before, after] = auto.split(VOICE);
    const n = name.startsWith(before) && name.endsWith(after ?? "") ? name.slice(before.length, name.length - (after ?? "").length).trim() : "";
    if (/^\d+$/.test(n)) return n;
  }
  return name;
}
