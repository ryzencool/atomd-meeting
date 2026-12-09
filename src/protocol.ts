// What the background (App.tsx) and the card (panels/Card.tsx) say to each
// other. The meeting comes in parts: each time the model reads what was
// said, those lines become a part with its take beside them; what was said
// since is the open part. The card gets the whole once, then only what
// changed, so a long meeting costs no more per word than a short one.

export type CardState = "idle" | "starting" | "recording" | "paused" | "ending";

/** A line heard, at `mm:ss` into the meeting. */
export type Line = { at: string; text: string };

/** The model's take on one part. */
export type PartTake = {
  /** A few words naming what the part was about. */
  topic: string;
  /** What was said in it, in a sentence or two. */
  gist: string;
  /** What is being discussed (the end: decisions and action items). */
  points: string[];
  /** What the user could say next (the end: follow-ups). */
  suggestions: string[];
  /** The whole meeting so far: shown on the end's part. */
  summary: string;
};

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
};

/** Background → card. */
export type Show =
  | { kind: "all"; head: Head; parts: Part[]; open: Line[]; elapsedMs: number; partial: string }
  | { kind: "head"; head: Head }
  | { kind: "part"; part: Part }
  | { kind: "drop"; id: number }
  | { kind: "open"; open: Line[] }
  | { kind: "tick"; elapsedMs: number; partial: string };

/** Card → background. */
export type Ask = { ask: "card" } | { do: "start" | "stop" | "pause" | "resume" | "refresh" | "note" };

/** At most this many parts stay on the card; the note has them all. */
export const PARTS_MAX = 40;

export const head = (): Head => ({ state: "idle", note: null, app: null, setup: false, error: null });

/** `mm:ss`, or `h:mm:ss` past an hour. */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}
