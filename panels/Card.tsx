/** @jsxImportSource nsh */
// The meeting's card. Kept small above the meeting it is "now": what the
// user could say, the points being discussed, the newest answer to their
// question, and under them the last words heard as a subtitle; the parts
// before fold to one line each. Wide (a tab), the meeting runs in rows:
// what was said on the left, the model's card for it beside those very
// lines. Both follow the meeting until the user scrolls up, and a bar at
// the bottom takes a note of theirs or a question to the model.
//
// Rows are keyed by part: the model writing one card redraws that card
// alone; a word heard redraws the subtitle; the clock and the level their
// own views.
import { Clipboard, computed, effect, Image, mount, Scroll, signal, Text, token, View, windowSize } from "nsh";
import { Input as BaseInput } from "nsh/base";

import type { JSX } from "nsh/jsx-runtime";

import { t, app, panel } from "../atomd";
import { Button, uiText } from "../atomd/panel";
import {
  type Answer, type Ask, blankHeard, clock, head as blankHead, type Head, type Heard, type Line, type Part, type PartTake,
  type Past, type Show,
} from "../src/protocol";

import askIcon from "./icons/ask.svg";
import checkIcon from "./icons/check.svg";
import chevronIcon from "./icons/chevron.svg";
import closeIcon from "./icons/close.svg";
import copyIcon from "./icons/copy.svg";
import downIcon from "./icons/down.svg";
import fileIcon from "./icons/file.svg";
import markIcon from "./icons/mark.svg";
import micIcon from "./icons/mic.svg";
import pauseIcon from "./icons/pause.svg";
import penIcon from "./icons/pen.svg";
import playIcon from "./icons/play.svg";
import sendIcon from "./icons/send.svg";
import stopIcon from "./icons/stop.svg";

// `<Each of key>`: the renderer's keyed rows (a global, as `If`).
declare const Each: <T>(props: {
  of: T[];
  key: (item: T) => unknown;
  children: (item: () => T, index: () => number) => JSX.Element;
}) => JSX.Element;

type Asset = typeof askIcon;

const locale = signal(panel.params.locale);
app.onChanged((state) => locale.set(state.locale));

const head = signal<Head>(blankHead());
const parts = signal<Part[]>([]);
const open = signal<Line[]>([]);
const answers = signal<Answer[]>([]);
const past = signal<Past[]>([]);
const elapsed = signal(0);
const level = signal(0);
const partial = signal<Heard>(blankHeard());
/** Cards the user opened or folded, by part. */
const folded = signal<Record<number, boolean>>({});
/** Suggestions the user put away, by their text. */
const hidden = signal<Record<string, boolean>>({});
/** The suggestion just copied, for a moment. */
const copied = signal<string | null>(null);
/** The answers the user put away. */
const shut = signal<Record<number, boolean>>({});
/** The whole transcript shown in the small card. */
const transcriptOpen = signal(false);

panel.onPluginMessage<Show>((m) => {
  if (!m || typeof m !== "object") return;
  switch (m.kind) {
    case "all":
      head.set(m.head);
      parts.set(m.parts);
      open.set(m.open);
      answers.set(m.answers);
      past.set(m.past);
      elapsed.set(m.elapsedMs);
      partial.set(m.partial);
      folded.set({});
      return;
    case "head": return head.set(m.head);
    case "open": return open.set(m.open);
    case "past": return past.set(m.past);
    case "tick":
      elapsed.set(m.elapsedMs);
      level.set(m.level);
      if (m.partial.text !== partial().text || m.partial.who !== partial().who) partial.set(m.partial);
      return;
    case "drop": return parts.set(parts().filter((p) => p.id !== m.id));
    case "part": {
      const all = parts();
      const i = all.findIndex((p) => p.id === m.part.id);
      return parts.set(i < 0 ? [...all, m.part] : all.map((p, j) => (j === i ? m.part : p)));
    }
    case "answer": {
      const all = answers();
      const i = all.findIndex((a) => a.id === m.answer.id);
      return answers.set(i < 0 ? [...all, m.answer] : all.map((a, j) => (j === i ? m.answer : a)));
    }
  }
});
const ask = (a: Ask) => panel.post(a);
ask({ ask: "card" });

const say = (key: string, vars?: Record<string, string | number>) => {
  locale();
  return t(key, vars);
};

// What is being said can run long before it is final: its end is what matters.
const tail = (s: string, n = 240) => (s.length > n ? "…" + s.slice(-n) : s);
const size = (n: number, line = n * 1.5) => ({ fontSize: uiText(n), lineHeight: uiText(line) });

const on = computed(() => ["starting", "recording", "paused"].includes(head().state));
const blank = computed(() => head().state === "idle" && !parts().length && !open().length);
const compact = computed(() => windowSize().width < 560);
const side = computed(() => Math.min(440, Math.max(300, windowSize().width * 0.4)));
const newest = computed(() => parts()[parts().length - 1]?.id ?? -1);
/** The newest take: what the small card shows as "now". */
const now = computed<{ part: Part; take: PartTake } | null>(() => {
  const all = parts();
  for (let i = all.length - 1; i >= 0; i--) {
    const take = all[i].take;
    if (take && (take.suggestions.length || take.points.length || take.gist)) return { part: all[i], take };
  }
  return null;
});

// ------------------------------------------------------------ small things

function Icon(props: { src: Asset; size?: number; color?: string }) {
  const s = props.size ?? 16;
  return <Image src={props.src} style={{ width: s, height: s, tintColor: token((props.color ?? "foreground") as "foreground") }} />;
}

/** A square button of an icon, with its name for screen readers and hover. */
function IconButton(props: { icon: Asset; label: string; onPress: () => void; color?: string; testID?: string }) {
  return (
    <View
      class="items-center justify-center rounded-(--radius-ui) hover:bg-accent active:bg-muted"
      style={{ width: 30, height: 30 }}
      onPress={props.onPress}
      accessibilityLabel={props.label}
      role="button"
      tooltip={props.label}
      testID={props.testID}
    >
      <Icon src={props.icon} color={props.color} />
    </View>
  );
}

function Label(props: { text: string }) {
  return <Text class="font-medium text-muted-foreground" style={size(11)}>{props.text}</Text>;
}

/** Who said a line, when it is known. */
function Who(props: { who?: Line["who"] }) {
  if (!props.who) return null;
  const me = props.who === "me";
  return (
    <View class={me ? "bg-primary/15 px-1.5" : "bg-muted px-1.5"} style={{ borderRadius: 4, alignSelf: "flex-start", marginTop: uiText(2) }}>
      <Text class={me ? "text-primary font-medium" : "text-muted-foreground font-medium"} style={size(10, 16)}>
        {say(me ? "who.me" : "who.them")}
      </Text>
    </View>
  );
}

// ------------------------------------------------------------ the bar

/** The recording's dot: it swells with what it hears. */
function Live() {
  return (
    <View class="items-center justify-center" style={{ width: 14, height: 14 }}>
      {() => {
        const h = head();
        const rec = h.state === "recording";
        const d = rec ? 8 + Math.min(1, level() * 3) * 6 : 8;
        return (
          <View
            class={rec ? "bg-destructive" : "bg-muted-foreground"}
            style={{ width: d, height: d, borderRadius: d / 2, transitionProperty: "width, height", transitionDuration: 120 }}
          />
        );
      }}
    </View>
  );
}

function Bar() {
  return (
    <View class="flex-row items-center gap-2 border-b border-border pl-3 pr-1.5" style={{ height: 44 }}>
      <Live />
      <Text class="font-semibold text-foreground" style={{ ...size(14), fontVariant: ["tabular-nums"] }} testID="meeting-clock">
        {() => {
          const h = head();
          return h.state === "ending" ? say("card.ending")
            : h.state === "idle" ? say("card.ended")
            : h.state === "starting" ? say("card.starting")
            : h.state === "paused" ? say("card.paused", { time: clock(elapsed()) })
            : clock(elapsed());
        }}
      </Text>
      {() => (head().app ? <Text class="text-muted-foreground shrink line-clamp-1" style={size(12)}>{head().app}</Text> : null)}
      <View class="flex-1" />
      {() => {
        const h = head();
        const going = h.state === "recording" || h.state === "paused";
        return (
          <View class="flex-row items-center">
            {going ? <IconButton icon={markIcon} label={say("card.mark")} onPress={() => ask({ do: "mark" })} testID="meeting-mark" /> : null}
            {going ? (
              <IconButton
                icon={h.state === "paused" ? playIcon : pauseIcon}
                label={h.state === "paused" ? say("card.resume") : say("card.pause")}
                onPress={() => ask({ do: h.state === "paused" ? "resume" : "pause" })}
                testID="meeting-pause"
              />
            ) : null}
            {h.note ? <IconButton icon={fileIcon} label={say("card.note")} onPress={() => ask({ do: "note" })} /> : null}
            {on() ? <IconButton icon={stopIcon} label={say("card.stop")} color="destructive" onPress={() => ask({ do: "stop" })} testID="meeting-stop" /> : null}
            {h.state === "idle" ? <IconButton icon={micIcon} label={say("card.start")} onPress={() => ask({ do: "start" })} /> : null}
          </View>
        );
      }}
    </View>
  );
}

// ------------------------------------------------------------ what asks for the user

/** One line across the card: what needs the user now, and its actions. */
function Notice(props: { text: string; tone?: "warn" | "plain"; children?: JSX.Element }) {
  return (
    <View class={props.tone === "warn" ? "flex-row items-center gap-2 border-b border-border bg-destructive/10 px-3 py-2" : "flex-row items-center gap-2 border-b border-border bg-accent px-3 py-2"}>
      <Text class="flex-1 text-foreground" style={size(13, 18)}>{props.text}</Text>
      {props.children}
    </View>
  );
}

function Notices() {
  return () => {
    const h = head();
    const out: JSX.Element[] = [];
    if (h.offer?.kind === "call") {
      out.push(
        <Notice text={say("offer.call", { app: h.offer.app })}>
          <Button label={say("offer.record")} variant="primary" onPress={() => ask({ do: "accept" })} testID="meeting-accept" />
          <IconButton icon={closeIcon} label={say("offer.dismiss")} onPress={() => ask({ do: "dismiss" })} />
        </Notice>,
      );
    } else if (h.offer?.kind === "over") {
      out.push(
        <Notice text={say("offer.over")}>
          <Button label={say("card.stop")} variant="primary" onPress={() => ask({ do: "accept" })} />
          <Button label={say("offer.goOn")} variant="ghost" onPress={() => ask({ do: "dismiss" })} />
        </Notice>,
      );
    }
    if (h.state === "paused" && h.pausedBy) {
      out.push(
        <Notice text={say(h.pausedBy === "disk" ? "paused.disk" : "paused.interruption")} tone="warn">
          {h.pausedBy === "disk" ? null : <Button label={say("card.resume")} variant="ghost" onPress={() => ask({ do: "resume" })} />}
        </Notice>,
      );
    }
    if (h.quiet) out.push(<Notice text={say("card.quiet")} tone="warn" />);
    if (h.setup) {
      out.push(
        <Notice text={say("card.setup")}>
          <Button label={say("card.retry")} variant="ghost" onPress={() => ask({ do: "refresh" })} />
        </Notice>,
      );
    }
    if (h.error) out.push(<Notice text={h.error} tone="warn" />);
    return out.length ? <View>{out}</View> : null;
  };
}

// ------------------------------------------------------------ the model's cards

function Suggestion(props: { text: string; final: boolean }) {
  const copy = () => {
    void Clipboard.writeText(props.text);
    copied.set(props.text);
    setTimeout(() => copied() === props.text && copied.set(null), 1_500);
  };
  return (
    <View class="flex-row items-start gap-1 bg-accent pl-3 pr-1 py-1.5 hover:bg-muted" style={{ borderRadius: 8 }} onPress={copy} role="button" accessibilityLabel={props.text}>
      <Text class="flex-1 text-foreground py-0.5" style={size(13, 19)}>{props.text}</Text>
      {() => <Icon src={copied() === props.text ? checkIcon : copyIcon} size={14} color="muted-foreground" />}
      {props.final ? null : (
        <View class="items-center justify-center hover:bg-background" style={{ width: 22, height: 22, borderRadius: 4 }}
          onPress={() => hidden.set({ ...hidden(), [props.text]: true })} role="button" accessibilityLabel={say("card.hide")}>
          <Icon src={closeIcon} size={12} color="muted-foreground" />
        </View>
      )}
    </View>
  );
}

function Points(props: { items: string[]; todo?: boolean }) {
  return (
    <View class="gap-1.5">
      {props.items.map((x) => (
        <View class="flex-row gap-2">
          {props.todo
            ? <View class="border border-muted-foreground" style={{ width: 12, height: 12, borderRadius: 3, marginTop: uiText(3.5) }} />
            : <View class="bg-primary" style={{ width: 4, height: 4, borderRadius: 2, marginTop: uiText(8) }} />}
          <Text class="flex-1 text-foreground" style={size(13, 19)}>{x}</Text>
        </View>
      ))}
    </View>
  );
}

/** What the model made of a part: its gist, what to say, the points; at the
 * end the whole meeting. */
function Take(props: { part: Part; take: PartTake | null }) {
  const p = props.part, k = props.take;
  const gist = p.final ? k?.summary || k?.gist : k?.gist;
  const kept = () => (k?.suggestions ?? []).filter((s) => p.final || !hidden()[s]);
  return (
    <View class="gap-3">
      {gist ? <Text class="text-foreground" style={size(13, 20)} testID={p.final ? "meeting-summary" : undefined}>{gist}</Text> : null}
      {p.final && k?.decisions.length ? <View class="gap-1.5"><Label text={say("card.decisions")} /><Points items={k.decisions} /></View> : null}
      {p.final && k?.todos.length ? <View class="gap-1.5"><Label text={say("card.todos")} /><Points items={k.todos} todo /></View> : null}
      {() => (kept().length ? (
        <View class="gap-1.5">
          <Label text={p.final ? say("card.next") : say("card.suggestions")} />
          {kept().map((s) => <Suggestion text={s} final={p.final} />)}
        </View>
      ) : null)}
      {k?.points.length ? <View class="gap-1.5"><Label text={p.final ? say("card.open") : say("card.points")} /><Points items={k.points} /></View> : null}
    </View>
  );
}

/** A part's card, folding to its topic and gist: older ones folded, the
 * newest and the end open. */
function TakeCard(props: { part: () => Part }) {
  const isShut = () => {
    const p = props.part();
    return folded()[p.id] ?? (p.id !== newest() && !p.thinking && !p.final);
  };
  const toggle = () => folded.set({ ...folded(), [props.part().id]: !isShut() });
  return (
    <View>
      {() => {
        const p = props.part();
        const k = p.take;
        const range = p.lines.length ? `${p.lines[0].at} – ${p.lines[p.lines.length - 1].at}` : "";
        return (
          <View class={p.id === newest() ? "gap-3 border border-primary/50 bg-background p-3" : "gap-3 border border-border bg-background p-3"} style={{ borderRadius: 10 }}>
            <View class="flex-row items-start gap-2" onPress={toggle} role="button">
              <View class="flex-1 gap-0.5">
                <Text class="text-muted-foreground" style={size(11)}>{p.final ? say("card.end") : range}</Text>
                <Text class="font-semibold text-foreground" style={size(14, 20)}>{k?.topic || (p.thinking ? say("card.thinking") : say("card.part"))}</Text>
              </View>
              {() => <View style={{ transform: [{ rotate: isShut() ? "0deg" : "90deg" }], marginTop: uiText(2) }}><Icon src={chevronIcon} size={14} color="muted-foreground" /></View>}
            </View>
            {() => {
              if (isShut()) return k?.gist ? <Text class="text-muted-foreground line-clamp-2" style={size(12)}>{k.gist}</Text> : null;
              return <Take part={p} take={k} />;
            }}
          </View>
        );
      }}
    </View>
  );
}

function AnswerCard(props: { answer: () => Answer }) {
  return () => {
    const a = props.answer();
    if (shut()[a.id]) return null;
    return (
      <View class="gap-2 border border-border bg-background p-3" style={{ borderRadius: 10 }}>
        <View class="flex-row items-start gap-2">
          <Icon src={askIcon} size={14} color="primary" />
          <Text class="flex-1 font-medium text-foreground" style={size(13, 19)}>{a.question}</Text>
          <View class="items-center justify-center hover:bg-accent" style={{ width: 22, height: 22, borderRadius: 4 }}
            onPress={() => shut.set({ ...shut(), [a.id]: true })} role="button" accessibilityLabel={say("card.hide")}>
            <Icon src={closeIcon} size={12} color="muted-foreground" />
          </View>
        </View>
        {a.error ? <Text class="text-destructive" style={size(12)}>{a.error}</Text>
          : <Text class={a.text ? "text-foreground" : "text-muted-foreground"} style={size(13, 20)}>{a.text || say("card.thinking")}</Text>}
      </View>
    );
  };
}

// ------------------------------------------------------------ what is said

function LineRow(props: { line: Line; dim?: boolean }) {
  const l = props.line;
  const mine = l.kind === "note" || l.kind === "mark";
  return (
    <View class="flex-row gap-3">
      <Text class="text-muted-foreground" style={{ ...size(11, 20), width: uiText(36), fontVariant: ["tabular-nums"] }}>{l.at}</Text>
      <View class="flex-1 flex-row gap-1.5">
        {mine ? <Icon src={l.kind === "mark" ? markIcon : penIcon} size={13} color="primary" /> : <Who who={l.who} />}
        <Text class={mine ? "flex-1 text-primary" : props.dim ? "flex-1 text-muted-foreground" : "flex-1 text-foreground"} style={size(14, 20)}>{l.text}</Text>
      </View>
    </View>
  );
}

function Lines(props: { lines: Line[]; dim: boolean }) {
  return <View class="gap-2">{props.lines.map((l) => <LineRow line={l} dim={props.dim} />)}</View>;
}

function Partial() {
  return () => {
    const p = partial();
    if (!p.text) return null;
    return (
      <View class="flex-row gap-3">
        <View style={{ width: uiText(36) }} />
        <View class="flex-1 flex-row gap-1.5">
          <Who who={p.who} />
          <Text class="flex-1 text-muted-foreground italic" style={size(14, 20)}>{tail(p.text)}</Text>
        </View>
      </View>
    );
  };
}

/** The open part: said since the model last read. */
function OpenLines() {
  return (
    <View class="gap-2">
      {() => <Lines lines={open()} dim={false} />}
      <Partial />
      {() => (!open().length && !partial().text && !parts().length && on() ? <Text class="text-muted-foreground" style={size(13)}>{say("card.silent")}</Text> : null)}
    </View>
  );
}

/** The open row's right side: when the next card comes. */
function Next() {
  return () => {
    const h = head();
    if (h.state === "idle" || h.setup) return null;
    const busy = parts().some((p) => p.thinking);
    const any = open().length > 0;
    return (
      <View class="flex-row items-center gap-2">
        <Text class="flex-1 text-muted-foreground" style={size(12)}>{busy ? say("card.thinking") : any ? say("card.soon") : say("card.waiting")}</Text>
        {h.state === "recording" && any && !busy ? <Button label={say("card.refresh")} variant="ghost" onPress={() => ask({ do: "refresh" })} /> : null}
      </View>
    );
  };
}

/** The last words heard, under "now" in the small card; pressed, the whole transcript. */
function Subtitle() {
  return () => {
    const said = [...parts().flatMap((p) => p.lines), ...open()].slice(-2);
    const p = partial();
    if (!said.length && !p.text) return null;
    return (
      <View class="gap-1 border-t border-border bg-sidebar px-3 py-2" onPress={() => transcriptOpen.set(true)} role="button" accessibilityLabel={say("card.transcript")}>
        {said.map((l) => (
          <View class="flex-row gap-1.5">
            {l.kind ? <Icon src={l.kind === "mark" ? markIcon : penIcon} size={12} color="primary" /> : <Who who={l.who} />}
            <Text class={l.kind ? "flex-1 text-primary line-clamp-1" : "flex-1 text-muted-foreground line-clamp-1"} style={size(12, 18)}>{l.text}</Text>
          </View>
        ))}
        {p.text ? (
          <View class="flex-row gap-1.5">
            <Who who={p.who} />
            <Text class="flex-1 text-foreground line-clamp-2" style={size(13, 19)}>{tail(p.text, 120)}</Text>
          </View>
        ) : null}
      </View>
    );
  };
}

// ------------------------------------------------------------ following the meeting

type Scroller = { scrollToEnd(o?: { animated?: boolean }): void };

/** A scroll that follows the meeting while the user is at its end; scrolled
 * up, it stays, and a button brings it back. */
function Following(props: { children: JSX.Element; watch: () => unknown; testID?: string }) {
  let scroller: Scroller | undefined;
  const follow = signal(true);
  let last = 0;
  effect(() => {
    props.watch();
    if (follow()) scroller?.scrollToEnd({ animated: true });
  });
  return (
    <View class="flex-1">
      <Scroll
        class="flex-1"
        contentClass="grow"
        testID={props.testID}
        ref={(r: unknown) => (scroller = r as Scroller)}
        onScroll={(e) => {
          const y = e.offset.y;
          const end = y + e.size.height >= e.contentSize.height - 32;
          if (end) follow.set(true);
          else if (y < last - 2) follow.set(false);
          last = y;
        }}
      >
        {props.children}
      </Scroll>
      {() => (follow() ? null : (
        <View class="absolute items-center" style={{ left: 0, right: 0, bottom: 10 }}>
          <View
            class="flex-row items-center gap-1.5 border border-border bg-background px-3 shadow-md hover:bg-accent"
            style={{ height: 28, borderRadius: 14 }}
            onPress={() => {
              follow.set(true);
              scroller?.scrollToEnd({ animated: true });
            }}
            role="button"
          >
            <Icon src={downIcon} size={13} />
            <Text class="text-foreground" style={size(12)}>{say("card.latest")}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

// ------------------------------------------------------------ the user's bar

/** A note of the user's or a question to the model, from the bottom. */
function Compose() {
  const mode = signal<"note" | "ask">("note");
  const draft = signal("");
  const send = () => {
    const text = draft().trim();
    if (!text) return;
    ask(mode() === "note" ? { write: text } : { question: text });
    draft.set("");
  };
  const Tab = (p: { m: "note" | "ask"; icon: Asset; label: string }) => (
    <View onPress={() => mode.set(p.m)} role="button" accessibilityLabel={p.label} tooltip={p.label}>
      {() => (
        <View class={mode() === p.m ? "items-center justify-center bg-background shadow-sm" : "items-center justify-center"} style={{ width: 28, height: 24, borderRadius: 6 }}>
          <Icon src={p.icon} size={14} color={mode() === p.m ? "foreground" : "muted-foreground"} />
        </View>
      )}
    </View>
  );
  return (
    <View class="flex-row items-center gap-2 border-t border-border px-2 py-2">
      <View class="flex-row bg-muted p-0.5" style={{ borderRadius: 8 }}>
        <Tab m="note" icon={penIcon} label={say("compose.note")} />
        <Tab m="ask" icon={askIcon} label={say("compose.ask")} />
      </View>
      <BaseInput
        class="flex-1 h-8 px-2.5 rounded-(--radius-ui) border border-border text-foreground"
        style={size(13, 18)}
        value={draft()}
        placeholder={mode() === "note" ? say("compose.notePlaceholder") : say("compose.askPlaceholder")}
        returnKeyType="send"
        submitBehavior="submit"
        onChange={(e) => draft.set(e.value)}
        onSubmit={send}
        testID="meeting-compose"
      />
      <IconButton icon={sendIcon} label={say("compose.send")} onPress={send} />
    </View>
  );
}

// ------------------------------------------------------------ small: now

function Now() {
  return (
    <View class="gap-4 p-3" selectable>
      {() => {
        const a = answers().filter((x) => !shut()[x.id]).at(-1);
        return a ? <AnswerCard answer={() => a} /> : null;
      }}
      {() => {
        const n = now();
        const busy = parts().some((p) => p.thinking && !p.take);
        if (!n) {
          return (
            <View class="gap-2 py-6 items-center">
              <Text class="text-muted-foreground text-center" style={size(13)}>
                {head().state === "idle" ? "" : busy ? say("card.thinking") : say("card.waiting")}
              </Text>
            </View>
          );
        }
        const p = n.part;
        return (
          <View class="gap-3">
            <View class="gap-0.5">
              <Text class="text-muted-foreground" style={size(11)}>{p.final ? say("card.end") : say("card.now")}</Text>
              <Text class="font-semibold text-foreground" style={size(16, 22)}>{n.take.topic || say("card.part")}</Text>
            </View>
            <Take part={p} take={n.take} />
          </View>
        );
      }}
      {() => {
        const before = parts().filter((p) => p.take && p !== now()?.part && !p.final);
        if (!before.length) return null;
        return (
          <View class="gap-2">
            <Label text={say("card.before")} />
            {before.slice().reverse().map((p) => <TakeCard part={() => p} />)}
          </View>
        );
      }}
    </View>
  );
}

function Transcript() {
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-2 border-b border-border pl-3 pr-1.5" style={{ height: 36 }}>
        <Text class="flex-1 font-medium text-foreground" style={size(13)}>{say("card.transcript")}</Text>
        <IconButton icon={closeIcon} label={say("card.close")} onPress={() => transcriptOpen.set(false)} />
      </View>
      <Following watch={() => [open(), parts().length, partial().text]}>
        <View class="gap-2 p-3">
          <Each of={parts()} key={(p: Part) => p.id}>
            {(p: () => Part) => <Lines lines={p().lines} dim />}
          </Each>
          <OpenLines />
        </View>
      </Following>
    </View>
  );
}

function Small() {
  return () =>
    transcriptOpen() ? <Transcript /> : (
      <View class="flex-1">
        <Scroll class="flex-1" contentClass="grow" testID="meeting-now">
          <Now />
        </Scroll>
        <Subtitle />
      </View>
    );
}

// ------------------------------------------------------------ wide: rows

/** A row: what was said in it, and its card beside it. */
function Row(props: { left: () => JSX.Element; right: () => JSX.Element }) {
  return (
    <View class="flex-row border-b border-border">
      <View class="flex-1 px-4 py-3">{props.left()}</View>
      <View class="border-l border-border bg-sidebar p-3" style={{ width: side() }}>{props.right()}</View>
    </View>
  );
}

function Wide() {
  return (
    <Following watch={() => [open(), parts().length, answers().length, partial().text]} testID="meeting-rows">
      <Each of={parts()} key={(p: Part) => p.id}>
        {(p: () => Part) => <Row left={() => <Lines lines={p().lines} dim={p().id !== newest()} />} right={() => <TakeCard part={p} />} />}
      </Each>
      {() => (head().state === "idle" && !open().length ? null : (
        <Row
          left={() => <OpenLines />}
          right={() => (
            <View class="gap-3">
              <Each of={answers()} key={(a: Answer) => a.id}>{(a: () => Answer) => <AnswerCard answer={a} />}</Each>
              <Next />
            </View>
          )}
        />
      ))}
      {/* The right column runs on to the bottom. */}
      <View class="flex-1 flex-row">
        <View class="flex-1" />
        <View class="border-l border-border bg-sidebar" style={{ width: side() }} />
      </View>
    </Following>
  );
}

// ------------------------------------------------------------ none on

function when(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function Idle() {
  return (
    <View class="flex-1 bg-background">
      <Notices />
      <Scroll class="flex-1" contentClass="grow">
        <View class="items-center gap-3 px-6 pt-10 pb-6">
          <View
            class="items-center justify-center bg-foreground active:translate-y-px"
            style={{ width: 56, height: 56, borderRadius: 28 }}
            onPress={() => ask({ do: "start" })}
            role="button"
            accessibilityLabel={say("card.start")}
            testID="meeting-start"
          >
            <Icon src={micIcon} size={22} color="background" />
          </View>
          <Text class="font-medium text-foreground" style={size(14)}>{say("card.start")}</Text>
          {() => (head().error ? <Text class="text-destructive text-center" style={size(12)}>{head().error}</Text> : null)}
        </View>
        {() => {
          const list = past();
          if (!list.length) return null;
          return (
            <View class="gap-1 px-3 pb-4">
              <View class="px-2 pb-1"><Label text={say("card.past")} /></View>
              {list.map((m) => (
                <View class="flex-row items-center gap-3 px-2 hover:bg-accent" style={{ height: 36, borderRadius: 6 }}
                  onPress={() => ask({ open: m.path })} role="button">
                  <Icon src={fileIcon} size={14} color="muted-foreground" />
                  <Text class="flex-1 text-foreground line-clamp-1" style={size(13)}>{m.title}</Text>
                  <Text class="text-muted-foreground" style={{ ...size(12), fontVariant: ["tabular-nums"] }}>{when(m.when)}</Text>
                </View>
              ))}
            </View>
          );
        }}
      </Scroll>
    </View>
  );
}

// ------------------------------------------------------------ the card

function Meeting() {
  return (
    <View class="flex-1 bg-background">
      <Bar />
      <Notices />
      {() => (compact() ? <Small /> : <Wide />)}
      {() => (on() ? <Compose /> : null)}
    </View>
  );
}

// The component runs once: what changes is read inside function children.
function Panel() {
  return <View class="flex-1">{() => (blank() ? <Idle /> : <Meeting />)}</View>;
}

mount(Panel);
