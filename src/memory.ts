// What the meeting assistant remembers between reads, kept from growing:
// telling two wordings of one thing apart from two things, and fitting
// many rows into a prompt so that each still has its place.

/** What makes two alike sentences different things: numbers, names in
 * Latin letters, and whether it is a no. */
function marks(text: string): string {
  const s = text.normalize("NFKC");
  return [
    ...(s.match(/\d+(?:[.:]\d+)*/g) ?? []),
    ...(s.match(/[零一二两兩三四五六七八九十百千万萬亿億]+/g) ?? []),
    ...(s.match(/(?<=\S\s*)\b\p{Lu}[\p{Script=Latin}\d]*/gu) ?? []).map((w) => w.toLowerCase()),
    ...(s.match(/不|没|沒|别|別|取消|\b(?:not?|never|cancel\w*)\b|n['’]t\b/gi) ?? []).map(() => "no"),
  ].sort().join(" ");
}

const bare = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "");

/** Who a "who — what" item is for. */
const who = (text: string) => bare(/^(.{1,24}?)\s*(?:—+|–|--|：|:|\s-\s)/.exec(text)?.[1] ?? "");

/** How alike two texts are, by the pairs of letters they share: 0 to 1. */
function alike(a: string, b: string): number {
  const pairs = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const p = a.slice(i, i + 2);
    pairs.set(p, (pairs.get(p) ?? 0) + 1);
  }
  let both = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const p = b.slice(i, i + 2);
    const n = pairs.get(p) ?? 0;
    if (n) {
      both++;
      pairs.set(p, n - 1);
    }
  }
  return (2 * both) / Math.max(1, a.length + b.length - 2);
}

const ALIKE = 0.7;

/** Whether two short texts say one thing. In doubt they don't: something
 * said twice is a smaller loss than something dropped. */
export function same(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)];
  if (!x || !y) return x === y;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 6 && long.includes(short) && marks(a) === marks(b)) return true;
  const [p, q] = [who(a), who(b)];
  if (p && q && p !== q) return false;
  return marks(a) === marks(b) && alike(x, y) >= ALIKE;
}

/** Something decided or taken on, as it was noted during the meeting. */
export type Noted = { at: string; text: string };

/** Noted things kept at most (`fit` gives each a place in NOTED_CHARS). */
export const NOTED_MAX = 250;

/** `text` noted at `at` into `list`, once: said again, the fuller wording
 * stays, where it first came. */
export function remember(list: Noted[], text: string, at: string) {
  const i = list.findIndex((n) => same(n.text, text));
  if (i < 0) list.push({ at, text });
  else if (text.length > list[i].text.length) list[i] = { at: list[i].at, text };
  if (list.length > NOTED_MAX) list.shift();
}

/** No row is cut shorter than this. */
const ROW_MIN = 40;

/** Rows in at most `max` characters, a line each. Too many, the long ones
 * are cut first, all to one length, so what came early keeps its place;
 * only when even that isn't enough are rows left out, evenly. */
export function fit(rows: string[], max: number): string {
  let kept = rows;
  const most = Math.max(1, Math.floor(max / (ROW_MIN + 1)));
  const size = (length: number) => kept.reduce((sum, r) => sum + Math.min(length, r.length) + 1, 0);
  if (size(Infinity) <= max + 1) return kept.join("\n");
  if (kept.length > most) kept = Array.from({ length: most }, (_, i) => rows[Math.floor((i * rows.length) / most)]);
  let [low, high] = [ROW_MIN, max];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (size(middle) <= max + 1) low = middle;
    else high = middle - 1;
  }
  return kept.map((r) => (r.length > low ? r.slice(0, low - 1) + "…" : r)).join("\n");
}

/** `text`, its beginning kept, in at most `max` characters. */
export const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + "…" : text);
