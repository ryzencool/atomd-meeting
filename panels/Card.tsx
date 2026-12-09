// The meeting's card: the meeting in parts, each a row. Left, what was
// said in it; right, beside those very lines, the model's card for it:
// its topic, what was said, what the user could say and the points. Older
// cards fold to their topic and gist (a press opens one again); the newest
// stays open. The last row is what is being said now, the model's next
// card to come. Narrow (a small window kept above the meeting), the card
// sits under its lines.
//
// Rows are keyed by part: the model writing one card redraws that card
// alone; a word heard redraws the last row; the clock, its own text.
import { computed, effect, mount, Scroll, signal, Text, View, windowSize } from "nsh";

import type { JSX } from "nsh/jsx-runtime";

import { onAppChanged, onPluginMessage, panelParams, postToPlugin, t } from "../atomd";
import { Button, Empty, uiText } from "../atomd-ui";
import { type Ask, clock, head as blankHead, type Head, type Line, type Part, type Show } from "../src/protocol";

// `<Each of key>`: the renderer's keyed rows (a global, as `If`).
declare const Each: <T>(props: {
  of: T[];
  key: (item: T) => unknown;
  children: (item: () => T, index: () => number) => JSX.Element;
}) => JSX.Element;

const locale = signal(panelParams.locale);
onAppChanged((app) => locale.set(app.locale));

const head = signal<Head>(blankHead());
const parts = signal<Part[]>([]);
const open = signal<Line[]>([]);
const elapsed = signal(0);
const partial = signal("");
/** Cards the user opened or folded, by part. */
const folded = signal<Record<number, boolean>>({});

onPluginMessage<Show>((m) => {
  if (!m || typeof m !== "object") return;
  switch (m.kind) {
    case "all":
      head.set(m.head);
      parts.set(m.parts);
      open.set(m.open);
      elapsed.set(m.elapsedMs);
      partial.set(m.partial);
      folded.set({});
      return;
    case "head": return head.set(m.head);
    case "open": return open.set(m.open);
    case "tick":
      elapsed.set(m.elapsedMs);
      partial.set(m.partial);
      return;
    case "drop": return parts.set(parts().filter((p) => p.id !== m.id));
    case "part": {
      const all = parts();
      const i = all.findIndex((p) => p.id === m.part.id);
      return parts.set(i < 0 ? [...all, m.part] : all.map((p, j) => (j === i ? m.part : p)));
    }
  }
});
const ask = (a: Ask) => postToPlugin(a);
ask({ ask: "card" });

const say = (key: string, vars?: Record<string, string | number>) => {
  locale();
  return t(key, vars);
};

// What is being said can run long before it is final: its end is what matters.
const tail = (s: string) => (s.length > 240 ? "…" + s.slice(-240) : s);
const size = (n: number, line = n * 1.5) => ({ fontSize: uiText(n), lineHeight: uiText(line) });

const blank = computed(() => head().state === "idle" && !head().note && !parts().length);
const wide = computed(() => windowSize().width >= 640);
const side = computed(() => Math.min(440, Math.max(300, windowSize().width * 0.4)));
const newest = computed(() => parts()[parts().length - 1]?.id ?? -1);

// ------------------------------------------------------------ the bar

function Bar() {
  return (
    <View class="flex-row items-center gap-3 border-b border-border px-4" style={{ height: 48 }}>
      {() => {
        const h = head();
        return (
          <View class="flex-row items-center gap-2">
            <View class={h.state === "recording" ? "bg-destructive" : "bg-muted-foreground"} style={{ width: 8, height: 8, borderRadius: 4 }} />
            <Text class="font-semibold text-foreground" style={size(14)} testID="meeting-clock">
              {() =>
                h.state === "ending" ? say("card.ending")
                : h.state === "idle" ? say("card.ended")
                : h.state === "paused" ? say("card.paused", { time: clock(elapsed()) })
                : clock(elapsed())}
            </Text>
            {h.app ? <Text class="text-muted-foreground" style={size(12)}>{h.app}</Text> : null}
          </View>
        );
      }}
      <View class="flex-1" />
      {() => {
        const h = head();
        const on = h.state === "starting" || h.state === "recording" || h.state === "paused";
        return (
          <View class="flex-row items-center gap-1">
            {h.note ? <Button label={say("card.note")} variant="ghost" onPress={() => ask({ do: "note" })} /> : null}
            {h.state === "recording" || h.state === "paused" ? (
              <Button label={h.state === "paused" ? say("card.resume") : say("card.pause")} variant="ghost" testID="meeting-pause"
                onPress={() => ask({ do: h.state === "paused" ? "resume" : "pause" })} />
            ) : null}
            {on ? <Button label={say("card.stop")} variant="pill" testID="meeting-stop" onPress={() => ask({ do: "stop" })} /> : null}
            {h.state === "idle" ? <Button label={say("card.start")} variant="primary" onPress={() => ask({ do: "start" })} /> : null}
          </View>
        );
      }}
    </View>
  );
}

// ------------------------------------------------------------ a row

function Lines(props: { lines: Line[]; dim: boolean }) {
  return (
    <View class="gap-2">
      {props.lines.map((l) => (
        <View class="flex-row gap-3">
          <Text class="text-muted-foreground" style={{ ...size(11, 20), width: uiText(34) }}>{l.at}</Text>
          <Text class={props.dim ? "flex-1 text-muted-foreground" : "flex-1 text-foreground"} style={size(14, 20)}>{l.text}</Text>
        </View>
      ))}
    </View>
  );
}

function Label(props: { text: string }) {
  return <Text class="font-medium text-muted-foreground" style={size(11)}>{props.text}</Text>;
}

/** The model's card for part `p`: a head that folds it, then what it made of the part. */
function TakeCard(props: { part: () => Part }) {
  const shut = () => {
    const p = props.part();
    return folded()[p.id] ?? (p.id !== newest() && !p.thinking && !p.final);
  };
  const toggle = () => {
    const p = props.part();
    folded.set({ ...folded(), [p.id]: !shut() });
  };
  return (
    <View>
      {() => {
        const p = props.part();
        const k = p.take;
        const range = p.lines.length ? `${p.lines[0].at} – ${p.lines[p.lines.length - 1].at}` : "";
        const fresh = p.id === newest();
        return (
          <View
            class={fresh ? "gap-3 border border-primary bg-background p-3" : "gap-3 border border-border bg-background p-3"}
            style={{ borderRadius: 10 }}
          >
            <View class="flex-row items-start gap-2" onPress={toggle}>
              <View class="flex-1 gap-0.5">
                <Text class="text-muted-foreground" style={size(11)}>{p.final ? say("card.end") : range}</Text>
                <Text class="font-semibold text-foreground" style={size(14, 20)}>
                  {k?.topic || (p.thinking ? say("card.thinking") : say("card.part"))}
                </Text>
              </View>
              <Text class="text-muted-foreground" style={size(12, 20)}>{() => (shut() ? "▸" : "▾")}</Text>
            </View>
            {() => {
              const gist = p.final ? k?.summary || k?.gist : k?.gist;
              if (shut()) return gist ? <Text class="text-muted-foreground line-clamp-2" style={size(12)}>{gist}</Text> : null;
              return (
                <View class="gap-3">
                  {gist ? <Text class="text-foreground" style={size(13)} testID={p.final ? "meeting-summary" : undefined}>{gist}</Text> : null}
                  {k?.suggestions.length ? (
                    <View class="gap-1.5">
                      <Label text={p.final ? say("card.next") : say("card.suggestions")} />
                      {k.suggestions.map((s) => (
                        <View class="bg-accent px-2.5 py-2" style={{ borderRadius: 8 }}>
                          <Text class="text-foreground" style={size(13, 19)}>{s}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {k?.points.length ? (
                    <View class="gap-1.5">
                      <Label text={p.final ? say("card.decisions") : say("card.points")} />
                      {k.points.map((x) => (
                        <View class="flex-row gap-2">
                          <View class="bg-primary" style={{ width: 4, height: 4, borderRadius: 2, marginTop: uiText(8) }} />
                          <Text class="flex-1 text-foreground" style={size(13, 19)}>{x}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            }}
          </View>
        );
      }}
    </View>
  );
}

/** A row: what was said in it, and its card beside or under it. */
function Row(props: { left: () => JSX.Element; right: () => JSX.Element }) {
  return () =>
    wide() ? (
      <View class="flex-row border-b border-border">
        <View class="flex-1 px-4 py-3">{props.left()}</View>
        <View class="border-l border-border bg-sidebar p-3" style={{ width: side() }}>{props.right()}</View>
      </View>
    ) : (
      <View class="gap-2 border-b border-border px-4 py-3">
        {props.left()}
        {props.right()}
      </View>
    );
}

/** The open row's right side: when the next card comes, or what is in its way. */
function Next() {
  return () => {
    const h = head();
    if (h.setup) {
      return (
        <View class="gap-2 border border-border bg-background p-3" style={{ borderRadius: 10 }}>
          <Text class="font-medium text-foreground" style={size(13)}>{say("card.setup")}</Text>
          <Text class="text-muted-foreground" style={size(12)}>{say("card.setupHint")}</Text>
          <View class="flex-row">
            <Button label={say("card.retry")} onPress={() => ask({ do: "refresh" })} />
          </View>
        </View>
      );
    }
    const busy = parts().some((p) => p.thinking);
    const any = open().length > 0;
    return (
      <View class="gap-2">
        {h.error ? <Text class="text-destructive" style={size(12)}>{h.error}</Text> : null}
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-muted-foreground" style={size(12)}>
            {h.state === "idle" ? "" : busy ? say("card.thinking") : any ? say("card.soon") : say("card.waiting")}
          </Text>
          {h.state === "recording" && any && !busy ? <Button label={say("card.refresh")} variant="ghost" onPress={() => ask({ do: "refresh" })} /> : null}
        </View>
      </View>
    );
  };
}

function OpenLines() {
  return (
    <View class="gap-2">
      {() => <Lines lines={open()} dim={false} />}
      {() =>
        partial() ? (
          <View class="flex-row gap-3">
            <View style={{ width: uiText(34) }} />
            <Text class="flex-1 text-muted-foreground italic" style={size(14, 20)}>{tail(partial())}</Text>
          </View>
        ) : null}
      {() => (!open().length && !partial() && !parts().length ? <Text class="text-muted-foreground" style={size(13)}>{say("card.silent")}</Text> : null)}
    </View>
  );
}

// ------------------------------------------------------------ the card

type Scroller = { scrollToEnd(o?: { animated?: boolean }): void };

function Meeting() {
  let scroller: Scroller | undefined;
  // Follows the meeting as it goes: a line heard, a card begun.
  effect(() => {
    open();
    parts().length;
    scroller?.scrollToEnd({ animated: true });
  });
  return (
    <View class="flex-1 bg-background">
      <Bar />
      <Scroll class="flex-1" contentClass="grow" ref={(r: unknown) => (scroller = r as Scroller)}>
        <Each of={parts()} key={(p: Part) => p.id}>
          {(p: () => Part) => <Row left={() => <Lines lines={p().lines} dim={p().id !== newest()} />} right={() => <TakeCard part={p} />} />}
        </Each>
        {() => (head().state === "idle" && !open().length ? null : <Row left={() => <OpenLines />} right={() => <Next />} />)}
        {/* The right column runs on to the bottom. */}
        {() => (wide() ? (
          <View class="flex-1 flex-row">
            <View class="flex-1" />
            <View class="border-l border-border bg-sidebar" style={{ width: side() }} />
          </View>
        ) : null)}
      </Scroll>
    </View>
  );
}

function Idle() {
  return (
    <View class="flex-1 bg-background">
      {() => <Empty title={say("card.idle")} hint={head().error ?? say("card.idleHint")} />}
      <View class="items-center pb-6">
        {() => <Button label={say("card.start")} variant="primary" testID="meeting-start" onPress={() => ask({ do: "start" })} />}
      </View>
    </View>
  );
}

// The component runs once: what changes is read inside function children.
function Panel() {
  return <View class="flex-1">{() => (blank() ? <Idle /> : <Meeting />)}</View>;
}

mount(Panel);
