// Telling a call from the apps using audio (atomd.audio.changed): an app
// taking input (a microphone) and playing sound at once, for CALL_MS, is
// on a call, whatever the app. The call is over once no app it watched
// has taken input for OVER_MS (a muted call keeps its microphone open).

import type { AudioApp } from "../atomd/api";

export const CALL_MS = 10_000;
export const OVER_MS = 30_000;

export type Call = { id: string; name: string };

export class Calls {
  /** Apps doing both, since when. */
  private both = new Map<string, { name: string; since: number }>();
  /** When an app last took input. */
  private heard = 0;
  /** Apps the user said no to, until their call ends. */
  private declined = new Set<string>();

  constructor(private ignored: (app: Call) => boolean = () => false) {}

  /** The apps using audio now, at `now`. */
  see(apps: AudioApp[], now: number) {
    const both = new Set<string>();
    for (const app of apps) {
      if (this.ignored(app)) continue;
      if (app.input) this.heard = now;
      if (!(app.input && app.output)) continue;
      both.add(app.id);
      if (!this.both.has(app.id)) this.both.set(app.id, { name: app.name, since: now });
    }
    for (const id of [...this.both.keys()]) if (!both.has(id)) this.both.delete(id);
    for (const id of [...this.declined]) if (!both.has(id)) this.declined.delete(id);
  }

  /** The call to ask about at `now`: one long enough, not declined. */
  started(now: number): Call | null {
    for (const [id, { name, since }] of this.both) {
      if (now - since >= CALL_MS && !this.declined.has(id) && !this.ignored({ id, name })) return { id, name };
    }
    return null;
  }

  /** Whether app `id` is still on a call. */
  ongoing(id: string): boolean {
    return this.both.has(id);
  }

  /** Every call on now, as if said no to. */
  declineAll() {
    for (const id of this.both.keys()) this.declined.add(id);
  }

  decline(id: string) {
    this.declined.add(id);
  }

  /** Whether the calls seem over at `now`: no input for OVER_MS. */
  over(now: number): boolean {
    return now - this.heard >= OVER_MS;
  }

  /** A recording began now: what comes before doesn't end it. */
  begin(now: number) {
    this.heard = now;
  }
}

/** Whether `app` is one of the names or ids the user listed. */
export function listed(list: string, app: Call): boolean {
  const names = list.split(/[,，\n]+/).map((n) => n.trim().toLowerCase()).filter(Boolean);
  return names.some((n) => n === app.id.toLowerCase() || n === app.name.toLowerCase());
}
