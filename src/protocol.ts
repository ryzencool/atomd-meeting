// What the background (App.tsx) and the card (panels/Card.tsx) say to each
// other. The meeting comes in parts: each time the model reads what was
// said, those lines become a part with its take beside them; what was said
// since is the open part. The card gets the whole once, then only what
// changed, so a long meeting costs no more per word than a short one.

export type CardState = "idle" | "starting" | "recording" | "paused" | "ending";

/** Who said a line: the user (their microphone), the others (the call's
 * sound), or not known (one source, or both mixed). */
export type Who = "me" | "them";

/** A line of the meeting, at `mm:ss` (`ms` into it, begun at `from`):
 * something said, a note the user wrote, or a moment they marked.
 * `speaker` is whose voice it is: a number (`"1"`), or a name read back
 * from a file; none for the user's own, or when it can't be told. */
export type Line = { at: string; ms: number; from?: number; text: string; who?: Who; speaker?: string; kind?: "note" | "mark" };

/** The voices' names the user gave, by number; which one is the user
 * themselves (`me`), to be told in a `room`: one microphone hears all. */
export type People = { names: Record<string, string>; me: string | null; room: boolean };
export const nobody = (room = false): People => ({ names: {}, me: null, room });

/** Where a voice's number goes in its automatic name (`who.speaker`). */
export const VOICE = "%{n}";

/** What a voice goes by: the name the user gave it, else its number put
 * by `auto` (`说话人 1`). */
export const calledBy = (key: string, names: Record<string, string>, auto: (n: string) => string) =>
  names[key] || (/^\d+$/.test(key) ? auto(key) : key);

/** The model's take on one part. */
export type PartTake = {
  /** A few words naming what the part was about. */
  topic: string;
  /** What was said in it, in a sentence or two. */
  gist: string;
  /** What is being discussed (the end: open questions). */
  points: string[];
  /** What the user could say next: shown as `Say` (the end: follow-ups). */
  suggestions: string[];
  /** The whole meeting so far: shown on the end's part. */
  summary: string;
  /** What was decided (shown on the end's part). */
  decisions: string[];
  /** Who does what (shown on the end's part). */
  todos: string[];
};

/** A stretch of the meeting on one topic, as the file has it. */
export type Chapter = { from: string; to: string; take: Pick<PartTake, "topic" | "gist" | "points"> };

export type Part = {
  id: number;
  lines: Line[];
  /** Null until the model starts writing. */
  take: PartTake | null;
  /** The model is writing its take. */
  thinking: boolean;
  /** The meeting's end: its take is the whole meeting's. */
  final: boolean;
};

/** What the card offers above the meeting, until answered. */
export type Offer = { kind: "call"; app: string } | { kind: "over" } | null;

/** What the card shows above the parts. */
export type Head = {
  state: CardState;
  /** The note the meeting is written to. */
  note: string | null;
  /** The app on the call, when it was noticed. */
  app: string | null;
  /** The model can't be used until the user sets it up (Settings → AI). */
  setup: boolean;
  error: string | null;
  /** Why it paused when not asked to: `interruption` or `disk`. */
  pausedBy: string | null;
  /** Recording, but nothing heard for a while: a muted microphone? */
  quiet: boolean;
  /** What is said isn't recognized now; it records on. */
  deaf: boolean;
  offer: Offer;
};

/** What the user could say now: the newest there is, whether a part's read
 * or a question just asked brought it. */
export type Say = { texts: string[] };

/** A question the user asked the model during the meeting. */
export type Answer = { id: number; at: string; question: string; text: string; thinking: boolean; error?: string };

/** A meeting written before, for the card when none is on. */
export type Past = { path: string; title: string; when: number };

/** Background → card. */
export type Show =
  | { kind: "all"; head: Head; parts: Part[]; open: Line[]; say: Say; answers: Answer[]; elapsedMs: number; partial: Heard; past: Past[]; people: People }
  | { kind: "head"; head: Head }
  | { kind: "part"; part: Part }
  | { kind: "drop"; id: number }
  | { kind: "open"; open: Line[] }
  | { kind: "say"; say: Say }
  | { kind: "answer"; answer: Answer }
  | { kind: "past"; past: Past[] }
  | { kind: "people"; people: People }
  | { kind: "tick"; elapsedMs: number; partial: Heard; level: number };

/** What is being said, not final yet, and by whom. */
export type Heard = { text: string; who?: Who };

/** Card → background. */
export type Ask =
  | { ask: "card" }
  | { do: "start" | "stop" | "pause" | "resume" | "refresh" | "note" | "mark" | "accept" | "dismiss" }
  | { write: string }
  | { question: string }
  | { open: string }
  /** Voice `voice` is `name`; `""`: by its number again. */
  | { voice: string; name: string }
  /** Voice `me` is the user. */
  | { me: string };

/** At most this many parts stay on the card; the note has them all. */
export const PARTS_MAX = 40;
/** At most this many answers stay on the card. */
export const ANSWERS_MAX = 20;

export const head = (): Head => ({
  state: "idle", note: null, app: null, setup: false, error: null, pausedBy: null, quiet: false, deaf: false, offer: null,
});

export const blankHeard = (): Heard => ({ text: "" });

/** `mm:ss`, or `h:mm:ss` past an hour. */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** The milliseconds of `mm:ss` or `h:mm:ss`; null for anything else. */
export function msOf(at: string): number | null {
  if (!/^\d{1,4}(:\d\d){1,2}$/.test(at)) return null;
  return at.split(":").reduce((sum, n) => sum * 60 + Number(n), 0) * 1000;
}

/** Who a recording's segment is from: its side (`from`, a recording of
 * both sources), else what was recorded (the others' sound alone is
 * theirs; the microphone alone hears the whole room). */
export function whoOf(from: unknown, source?: string): Who | undefined {
  if (from === "mic") return "me";
  if (from === "system") return "them";
  return source === "system" ? "them" : undefined;
}
