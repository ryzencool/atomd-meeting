// When the model reads. Two lines, neither waiting for the other:
//
// - the slow one takes what was said since it last did (a part of the
//   meeting). It is due at the pace the user chose, or sooner when much
//   was said, and then waits a moment for a pause, so a part ends where
//   people stop talking and not in the middle of a sentence;
// - the fast one only finds something to say, the moment it is needed:
//   the others asked something, named the user or what they care about,
//   or the user marked the moment.
//
// Only decisions live here, on times handed in: no clock, no model. The
// plugin and the replay (evals/) drive the same ones.
import type { Line } from "./protocol";

export type Pace = "fast" | "normal" | "calm";

/** How often the slow line reads, by pace. */
export const EVERY_MS: Record<Pace, number> = { fast: 30_000, normal: 60_000, calm: 120_000 };
/** How often to ask what is due. Fine enough to see a pause. */
export const TICK_MS = 1_000;
/** The first part as soon as there is this much to read, */
export const FIRST_CHARS = 80;
/** or this long after the start; */
export const FIRST_MS = 20_000;
/** later ones early when this much is new. */
export const MANY_CHARS = 1_500;
/** Nothing heard for this long is a pause. Shorter ones are breaths, and
 * the user's own words are final about 2 s after they are said. */
export const PAUSE_MS = 2_500;
/** A part that is due waits at most this long for a pause. */
export const PAUSE_WAIT_MS = 12_000;
/** After a failed read: 5, 10, 20, 30, 30… seconds, never longer than the
 * quickest pace. */
export const RETRY_MS = 5_000;
export const RETRY_MAX_MS = 30_000;

/** Between two fast reads, by pace (the light one spends less). */
export const SAY_GAP_MS: Record<Pace, number> = { fast: 10_000, normal: 10_000, calm: 30_000 };
/** What called for a fast read is past after this long. */
export const SAY_PAST_MS = 15_000;
/** A fast read still out after this long gives way to a newer one. */
export const SAY_LONG_MS = 15_000;
/** The same name or term calls again only after this long. */
export const MENTION_MS = 60_000;

/** Who asked isn't known (one microphone hears the whole room): it calls
 * only once it has hung this long, nobody taking it up. */
export const HANG_MS = 1_500;
/** A line this long that asks nothing takes up what was asked; a shorter
 * one ("嗯", "let me see") doesn't. */
const REPLY_CHARS = 8;

/** What calls for a fast read, the more pressing first. */
export type Trigger = "mark" | "question" | "mention";
const RANK: Record<Trigger, number> = { mark: 2, question: 1, mention: 0 };

export class Strategy {
  /** When the slow line last read, or tried to. */
  private read = 0;
  /** When something was last heard, final or not. */
  private voice = 0;
  /** Since when a part is due, waiting for a pause. */
  private due: number | null = null;
  private fails = 0;
  private retryAt = 0;
  private first = true;

  /** `unsure`: it may be the user's own words. */
  private wanted: { why: Trigger; at: number; unsure: boolean } | null = null;
  private said = -Infinity;
  private mentioned = new Map<string, number>();

  begin(now: number) {
    this.read = this.voice = now;
  }

  /** Something is being said. */
  hearing(now: number) {
    this.voice = now;
  }

  /** Whether the slow line reads now, `chars` waiting for it. */
  readDue(now: number, chars: number, pace: Pace): boolean {
    if (!chars || now < this.retryAt) return false;
    const since = now - this.read;
    const due = this.first
      ? chars >= FIRST_CHARS || since >= FIRST_MS
      : chars >= MANY_CHARS || since >= EVERY_MS[pace];
    // Tried and failed: it has waited long enough.
    if (this.fails) return true;
    if (!due) {
      this.due = null;
      return false;
    }
    this.due ??= now;
    return now - this.voice >= PAUSE_MS || now - this.due >= PAUSE_WAIT_MS;
  }

  reading(now: number) {
    this.read = now;
    this.due = null;
  }

  readDone() {
    this.first = false;
    this.fails = 0;
    this.retryAt = 0;
  }

  readFailed(now: number) {
    this.retryAt = now + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** this.fails);
    this.fails++;
  }

  /** The user changed what failed (the model, its key): no more waiting. */
  retry() {
    this.retryAt = 0;
  }

  /** A line was said: does it call for something to say? `terms` are the
   * user's (`termsOf`). The user's own lines never do; one whose speaker
   * isn't known does until someone takes it up. */
  heard(line: Line, terms: string[], now: number) {
    if (line.kind === "mark") return this.want("mark", now, false);
    if (line.kind || line.who === "me") return;
    const unsure = !line.who, asked = asks(line.text);
    if (unsure && this.wanted?.unsure && !asked && Array.from(line.text).length >= REPLY_CHARS) this.wanted = null;
    const named = terms.filter((term) => mentions(line.text, term) && now - (this.mentioned.get(term) ?? -Infinity) >= MENTION_MS);
    for (const term of named) this.mentioned.set(term, now);
    if (asked) this.want("question", now, unsure);
    else if (named.length) this.want("mention", now, unsure);
  }

  private want(why: Trigger, now: number, unsure: boolean) {
    if (this.wanted && now - this.wanted.at < SAY_PAST_MS && RANK[this.wanted.why] > RANK[why]) return;
    this.wanted = { why, at: now, unsure };
  }

  /** What the fast line reads for now, if anything: `out` is when the one
   * still out began. */
  sayDue(now: number, pace: Pace, out: number | null): Trigger | null {
    if (!this.wanted) return null;
    if (now - this.wanted.at > Math.max(SAY_PAST_MS, SAY_GAP_MS[pace])) {
      this.wanted = null;
      return null;
    }
    if (this.wanted.unsure && now - this.voice < HANG_MS) return null;
    if (now - this.said < SAY_GAP_MS[pace]) return null;
    if (out !== null && now - out < SAY_LONG_MS) return null;
    return this.wanted.why;
  }

  saying(now: number) {
    this.said = now;
    this.wanted = null;
  }

  /** The fast read had nothing to say: the next needn't wait for it. */
  unsaid() {
    this.said = -Infinity;
  }
}

// ------------------------------------------------------------ what was said

/** The sentences of `text`, and whether each ends in a question mark. */
function sentences(text: string): { said: string; mark: boolean }[] {
  const parts = text.trim().replace(/(\d)\.(\d)/g, "$1·$2").match(/[^。.!！?？\n]+[。.!！?？…\s"'”’」』)）]*/g) ?? [];
  return parts.map((p) => {
    const said = p.trim().replace(/[。.!！?？…,，、\s"'”’」』)）]+$/, "");
    return { said, mark: /[?？]/.test(p.slice(p.indexOf(said) + said.length)) };
  });
}

const ASK_ZH = [
  // 吗 / 呢 at the end; 么 only as one (not 什么的, 那么, 这么, 怎么).
  /[吗嗎呢]$/, /[^那这這怎什多要][么麼]$/, /(什么|什麼|怎么办|怎麼辦|怎么样|怎麼樣|多少|多久|几天|幾天|几号|幾號|哪天|哪个|哪個|哪些|谁|誰|什么时候|什麼時候)$/,
  /怎么看|怎麼看|怎么想|怎麼想|你们?觉得|你們?覺得|您觉得|您覺得|什么(意见|想法|建议)|什麼(意見|想法|建議)|(能|可|是)否/,
  // 能不能, 要不要, 行不行, 有没有.
  /(.)不\1|有(没|沒)有/,
];
const ASK_JA = [/(です|ます|でした|ました|ません|でしょう)か(ね)?$/, /かな$/, /どう(思|です|でしょう)|いかが/];
const ASK_EN = [
  /\b(what do you think|what about you|how about you|any thoughts|your (thoughts|take|view|opinion)|do you agree|does that work|are you ok(ay)? with)\b/i,
  /^((so|and|but|ok|okay|well|then|now),? )*(what|why|how|when|where|who|which)(['’]s| is| are| was| do| does| did| can| could| would| will| should| about) /i,
  /^((so|and|but|ok|okay|well|then|now),? )*(is|are|do|does|did|can|could|would|will|should|have|has) (you|we|it|they|there|that|this|i|the|your|our) /i,
];

/** Whether a line is a question to answer, told cheaply in Chinese, English
 * and Japanese: by a question mark in its last two sentences, else, as
 * recognized speech may have none, by how the last is put. One wrong costs
 * a small read; "right?" alone is no question. */
export function asks(text: string): boolean {
  const last = sentences(text).slice(-2).filter((s) => Array.from(s.said).length >= 4);
  if (last.some((s) => s.mark)) return true;
  const said = last.at(-1)?.said ?? "";
  return [...ASK_ZH, ...ASK_JA, ...ASK_EN].some((r) => r.test(said));
}

const LEAD = /^(我的名字(是|叫)|大家(都)?叫我|叫我|我(们|們)?(是|叫|姓|关注|關注|关心|關心|在意|在乎|负责|負責|主要|做)?|关注|關注|关心|關心|在意|负责|負責|主要|目前|私は|僕は|担当は)\s*|^(i['’]?m|i am|my name is|call me|i (care about|run|lead|manage|own|work (on|in|at|as|for)|do)|care about|responsible for|in charge of|the|a|an|my)\s+/i;
const TAIL = /(です|を担当(しています)?|担当|等等|等|之类|之類)$/;
const PLAIN = new Set(["me", "it", "you", "we", "them", "team", "company", "people", "work", "公司", "团队", "團隊", "会议", "會議", "工作", "事情", "问题", "問題"]);
/** Terms of the user's listened for, at most. */
export const TERMS_MAX = 12;

/** The names and things in what the user says of themselves ("我是产品
 * 经理张伟，关注排期和风险": 产品经理张伟, 排期, 风险). */
export function termsOf(me: string): string[] {
  const out: string[] = [];
  for (const piece of me.slice(0, 500).split(/[,，;；。.、/\n!！()（）]|\s(?:and|or|&)\s|以及|和|(?<!参|參)[与與]/i)) {
    let term = piece.trim();
    for (let before = ""; before !== term; ) {
      before = term;
      term = term.replace(LEAD, "").trim();
    }
    term = term.replace(TAIL, "").trim();
    const n = Array.from(term).length;
    if (n < 2 || n > 30 || PLAIN.has(term.toLowerCase()) || out.includes(term)) continue;
    out.push(term);
    // A name after a role is called by itself: 产品经理张伟 → 张伟.
    const name = /(?:经理|經理|总监|總監|主管|工程师|工程師|设计师|設計師|负责人|負責人|老师|老師)(\p{Script=Han}{2,3})$/u.exec(term)?.[1];
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, TERMS_MAX);
}

/** Whether `text` has `term` in it: a word of its own where words have spaces. */
export function mentions(text: string, term: string): boolean {
  if (!/^[\p{Script=Latin}\d]/u.test(term)) return text.includes(term);
  const at = text.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0) return false;
  const letter = /[\p{Script=Latin}\d]/u;
  return !letter.test(text[at - 1] ?? "") && !letter.test((text[at + term.length] ?? "").replace(/s/i, ""));
}
