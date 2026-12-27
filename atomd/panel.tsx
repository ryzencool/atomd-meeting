/** @jsxImportSource nsh */
// atomd/panel: components that make a panel look like atomd, under the
// names and props of atomd's catalog (`Column`, `Row`, `Card`, `Text`,
// `Button`…), so a component moves between a view and a panel by changing
// its import. `Page`, `Section`, `Field` and `SettingRow` are a panel's
// own (a test keeps the rest to the catalog's names). atomd gives every panel its theme when it opens and again
// when the theme changes; atomd/theme.json gives the same defaults to
// nsh build and nsh dev. `atomd plugin sync` rewrites this file.
//
// The components wrap nsh/base for keyboard, focus and accessibility.
// Use the same token classes and size helpers in the rest of the panel.

import { Canvas, signal, Text as NshText, token, View } from "nsh";
import type { JSX } from "nsh/jsx-runtime";
import {
  Button as BaseButton, Checkbox as BaseCheckbox, DataTable as BaseDataTable, DatePicker as BaseDatePicker, Dialog as BaseDialog, Input as BaseInput,
  Popover as BasePopover, Progress as BaseProgress, Radio as BaseRadio, RadioGroup as BaseRadioGroup, Select as BaseSelect, Sheet as BaseSheet,
  Slider as BaseSlider, Switch as BaseSwitch, Tab as BaseTab, Tabs as BaseTabs, Tooltip as BaseTooltip,
} from "nsh/base";

// A corner written as atomd draws it by default, drawn at its role of the
// theme's shape scale (radius-xs..xl), as atomd draws its own corners.
// Each role: its token, its default and the sizes below which it is it.
const CORNERS: [string, number, number][] = [
  ["radius-xs", 4, 5.5],
  ["radius-sm", 8, 9.5],
  ["radius-md", 12, 13],
  ["radius-lg", 16, 20],
  ["radius-xl", 28, Infinity],
];
const LINES: [string, number, number][] = [
  ["line-thin", 0.5, 0.75],
  ["line", 1, 1.5],
  ["line-thick", 2, Infinity],
];

// The role tokens (`radius-*`, `line-*`) are atomd's, not in NSH's typed set.
const role = (name: string): number => Number((token as (name: string) => unknown)(name));

function scaled(roles: [string, number, number][], size: number): number {
  const [name, base] = roles.find(([, , below]) => size < below)!;
  return size * (role(name) / base);
}

export function radius(size: number): number {
  return scaled(CORNERS, size);
}

// A line written `width` wide (0.5, 1, 2), drawn at line-thin, line or
// line-thick.
export function line(width: number): number {
  return scaled(LINES, width);
}

// A capsule's corners (a switch, a chip, a pill button): the theme's
// radius-full, round ends by default. A dot or an avatar that is a circle
// by what it means keeps rounded-full.
export function pill(): number {
  return role("radius-full");
}

export function uiText(size: number): number {
  return size * (token("text-ui") / 13);
}

export function docText(size: number): number {
  return size * (token("text-doc") / 16);
}

type Children = JSX.Element | JSX.Element[] | string | number | null | undefined | false;
type Tone = "muted" | "faint" | "danger" | "accent";

const TONE: Record<Tone | "default", string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  faint: "text-faint-foreground",
  danger: "text-destructive",
  accent: "text-primary-text",
};
const SIZE = { xs: 11, sm: 12, base: 13, lg: 16 } as const;
const textStyle = (size: keyof typeof SIZE) => ({ fontSize: uiText(SIZE[size]), lineHeight: uiText(SIZE[size] * 1.45) });

/** A panel's page: atomd's background, 24 in from its edges. */
export function Page(props: { children?: Children; className?: string }) {
  return <View class={`flex-1 gap-4 p-6 bg-background ${props.className ?? ""}`}>{props.children}</View>;
}

/** Children one under another, `gap` apart (8). */
export function Column(props: { gap?: number; children?: Children; className?: string }) {
  return <View class={`flex-col ${props.className ?? ""}`} style={{ gap: props.gap ?? 8 }}>{props.children}</View>;
}

const JUSTIFY = { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" } as const;
/** Children side by side, centered across, `gap` apart (8). */
export function Row(props: { gap?: number; justify?: keyof typeof JUSTIFY; children?: Children; className?: string }) {
  return (
    <View class={`flex-row items-center ${JUSTIFY[props.justify ?? "start"]} ${props.className ?? ""}`} style={{ gap: props.gap ?? 8 }}>
      {props.children}
    </View>
  );
}

/** A raised card: atomd's card fill, radius 12. */
export function Card(props: { gap?: number; children?: Children; className?: string }) {
  return (
    <View
      class={`bg-card p-4 ${props.className ?? ""}`}
      style={{ gap: props.gap ?? 4, ...(/(?:^|\s|:)!?rounded(?:-|!?(?:\s|$))/.test(props.className ?? "") ? {} : { borderRadius: radius(12) }) }}
    >
      {props.children}
    </View>
  );
}

/** A paragraph: `text` or its children, in a tone, size and weight. */
export function Text(props: {
  text?: string | number; children?: Children; tone?: Tone; size?: "xs" | "sm" | "lg";
  weight?: "medium" | "semibold"; mono?: boolean; strike?: boolean; center?: boolean;
}) {
  const cls = [
    TONE[props.tone ?? "default"],
    props.weight === "semibold" ? "font-semibold" : props.weight === "medium" ? "font-medium" : "",
    props.mono ? "font-mono" : "", props.strike ? "line-through" : "", props.center ? "text-center" : "",
  ].join(" ");
  return <NshText class={cls} style={textStyle(props.size ?? "base")}>{props.text ?? props.children}</NshText>;
}

/** A title: `text` or its children; `h1` to `h4` (h2). */
export function Heading(props: { text?: string; children?: Children; level?: "h1" | "h2" | "h3" | "h4" }) {
  const size = { h1: 22, h2: 18, h3: 15, h4: 13 }[props.level ?? "h2"];
  return <NshText class="font-semibold text-foreground" style={{ fontSize: uiText(size), lineHeight: uiText(size * 1.4) }}>{props.text ?? props.children}</NshText>;
}

/** A group with a quiet title over it. */
export function Section(props: { title?: string; children?: Children }) {
  return (
    <View class="gap-2">
      {props.title ? <NshText class="text-(length:--text-ui) font-medium text-muted-foreground">{props.title}</NshText> : null}
      {props.children}
    </View>
  );
}

/** A label and its value on one line, as a stat. */
export function Field(props: { label: string; value: string | number }) {
  return (
    <View class="flex-row items-center justify-between py-1">
      <NshText class="text-muted-foreground" style={textStyle("base")}>{props.label}</NshText>
      <NshText class="font-semibold text-foreground" style={textStyle("base")}>{props.value}</NshText>
    </View>
  );
}

/** A setting: its label and help on the left, its control on the right. */
export function SettingRow(props: { label: string; help?: string; children?: Children }) {
  return (
    <View class="flex-row items-center gap-4 py-2">
      <View class="flex-1 gap-0.5">
        <NshText class="text-foreground" style={textStyle("base")}>{props.label}</NshText>
        {props.help ? <NshText class="text-(length:--text-ui) text-muted-foreground">{props.help}</NshText> : null}
      </View>
      {props.children}
    </View>
  );
}

/** A hairline between parts. */
export function Divider() {
  return <View class="h-px bg-border" />;
}

const BUTTON = {
  // The one action of a part: ink on the page, as atomd's primary button.
  primary: "h-8 min-w-18 px-3 items-center justify-center rounded-(--radius-ui) bg-foreground active:translate-y-px disabled:opacity-40",
  // A filled quiet action.
  secondary: "h-7.5 px-3 items-center justify-center bg-secondary hover:bg-accent active:bg-muted disabled:opacity-40",
  // An action among others: a hairline pill, as Settings' buttons.
  outline: "h-7.5 px-3 items-center justify-center border border-border hover:bg-accent active:bg-muted disabled:opacity-40",
  // A quiet action: no fill until hovered, as atomd's toolbar buttons.
  ghost: "h-8 px-2 items-center justify-center rounded-(--radius-ui) hover:bg-accent active:bg-muted disabled:opacity-40",
  // One that deletes or can't be taken back.
  danger: "h-7.5 px-3 items-center justify-center border border-border hover:bg-accent active:bg-muted disabled:opacity-40",
} as const;

const BUTTON_TEXT = {
  primary: "font-medium text-background",
  secondary: "text-(length:--text-ui) text-secondary-foreground",
  outline: "text-(length:--text-ui) text-foreground",
  ghost: "text-foreground",
  danger: "text-(length:--text-ui) text-destructive",
} as const;

/** A button: `primary` for the one action of a part, `outline` (the
 * default) for one among others, `ghost` for a quiet one, `danger` for
 * one that can't be taken back. */
export function Button(props: {
  label: string;
  onPress: () => void;
  variant?: keyof typeof BUTTON;
  disabled?: boolean;
  /** The id UI tests find it by. */
  testID?: string;
}) {
  const variant = props.variant ?? "outline";
  const rounded = variant === "primary" || variant === "ghost";
  return (
    <BaseButton
      class={BUTTON[variant]}
      style={rounded ? undefined : { borderRadius: radius(8) }}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
    >
      <NshText class={BUTTON_TEXT[variant]} style={rounded ? textStyle("base") : undefined}>
        {props.label}
      </NshText>
    </BaseButton>
  );
}

/** A text field: 32 high, radius 10, a hairline, as atomd's. */
export function Input(props: {
  value?: string;
  placeholder?: string;
  onChange?: (text: string) => void;
  onSubmit?: (text: string) => void;
}) {
  return (
    <BaseInput
      class="h-8 px-2.5 rounded-(--radius-ui) border border-border text-foreground"
      style={textStyle("base")}
      value={props.value}
      placeholder={props.placeholder}
      onChange={props.onChange ? (e) => props.onChange?.(e.value) : undefined}
      onSubmit={props.onSubmit ? (e) => props.onSubmit?.(e.text) : undefined}
    />
  );
}

// A small line drawing in a 16-point box: a check, a chevron.
const CHECK = [4, 8.5, 7, 11.5, 12, 5];
const CHEVRON = [5, 6.5, 8, 9.5, 11, 6.5];
function Mark(props: { points: number[]; color: "primary-foreground" | "muted-foreground" }) {
  return (
    <Canvas
      class="size-4"
      draw={(cx) => {
        cx.strokeStyle = String(token(props.color));
        cx.lineWidth = 1.5;
        cx.lineCap = cx.lineJoin = "round";
        cx.beginPath();
        for (let n = 0; n < props.points.length; n += 2) cx.lineTo(props.points[n], props.points[n + 1]);
        cx.stroke();
      }}
    />
  );
}

/** One of a list: its value, or its value and what it says. */
export type Option = string | { value: string; label: string };
const valueOf = (option: Option) => (typeof option === "string" ? option : option.value);
const labelOf = (option: Option) => (typeof option === "string" ? option : option.label);

// The box a control is pressed at, and the card what it opens is in.
const FIELD = "h-8 px-2.5 flex-row items-center justify-between gap-2 rounded-(--radius-ui) border border-border hover:bg-accent disabled:opacity-40";
const POPUP = "rounded-(--radius-md) border border-popover-edge bg-popover shadow-popover";

function Trigger(props: { says?: string; placeholder?: string; disabled?: boolean; testID?: string }) {
  return (
    <BaseButton class={FIELD} disabled={props.disabled} testID={props.testID}>
      <NshText class={`shrink line-clamp-1 ${props.says ? "text-foreground" : "text-placeholder"}`} style={textStyle("base")}>{props.says || props.placeholder || " "}</NshText>
      <Mark points={CHEVRON} color="muted-foreground" />
    </BaseButton>
  );
}

/** One of a list of options, picked from a menu. */
export function Select(props: { options: Option[]; value?: string; onChange: (value: string) => void; placeholder?: string; testID?: string }) {
  return (
    <BaseSelect
      items={props.options.map((option) => ({ value: valueOf(option), title: labelOf(option) }))}
      value={props.value ?? null}
      onChange={(e) => e.value !== null && props.onChange(e.value)}
      trigger={<Trigger says={props.options.filter((option) => valueOf(option) === props.value).map(labelOf)[0]} placeholder={props.placeholder} testID={props.testID} />}
      popupClass={`${POPUP} p-1`}
      backdropClass="bg-overlay"
      itemClass="min-h-7.5 justify-center rounded-(--radius-xs) px-2 text-(length:--text-ui) text-foreground focus:bg-accent selected:font-medium selected:text-primary-text"
    />
  );
}

/** One of a few options, one under another. */
export function Radio(props: { options: Option[]; value?: string; onChange: (value: string) => void }) {
  return (
    <BaseRadioGroup class="gap-2">
      {props.options.map((option) => (
        <BaseRadio class="group flex-row items-center gap-2" checked={props.value === valueOf(option)} onChange={() => props.onChange(valueOf(option))} accessibilityLabel={labelOf(option)}>
          <View class="size-4 items-center justify-center rounded-full border border-checkbox-border group-checked:border-primary">
            <View class="size-2 rounded-full group-checked:bg-primary" />
          </View>
          <NshText class="text-foreground" style={textStyle("base")}>{labelOf(option)}</NshText>
        </BaseRadio>
      ))}
    </BaseRadioGroup>
  );
}

/** One of a few options side by side, in a track. */
export function Segmented(props: { options: Option[]; value?: string; onChange: (value: string) => void }) {
  return (
    <BaseTabs class="flex-row self-start gap-0.5 bg-muted p-0.5" style={{ borderRadius: radius(8) }}>
      {props.options.map((option) => (
        <BaseTab
          class="group h-7 justify-center px-3 selected:bg-background selected:shadow-card"
          style={{ borderRadius: radius(6) }}
          selected={props.value === valueOf(option)}
          onPress={() => props.onChange(valueOf(option))}
        >
          <NshText class="text-(length:--text-ui) text-muted-foreground group-selected:text-foreground">{labelOf(option)}</NshText>
        </BaseTab>
      ))}
    </BaseTabs>
  );
}

/** Tabs over a page: the one shown is `value`, what it shows is the page's. */
export function Tabs(props: { tabs: Option[]; value?: string; onChange: (value: string) => void }) {
  return (
    <BaseTabs class="flex-row gap-4 border-b border-border">
      {props.tabs.map((tab) => (
        <BaseTab class="group h-8 justify-center border-b-2 border-transparent selected:border-primary" selected={props.value === valueOf(tab)} onPress={() => props.onChange(valueOf(tab))}>
          <NshText class="text-muted-foreground group-selected:font-medium group-selected:text-foreground" style={textStyle("base")}>{labelOf(tab)}</NshText>
        </BaseTab>
      ))}
    </BaseTabs>
  );
}

/** A number picked by dragging, from `min` (0) to `max` (100). */
export function Slider(props: { value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number; label?: string }) {
  return (
    <BaseSlider
      value={props.value}
      min={props.min ?? 0}
      max={props.max ?? 100}
      step={props.step ?? 1}
      onChange={(e) => props.onChange(typeof e.value === "number" ? e.value : e.value[0])}
      accessibilityLabel={props.label ?? null}
      trackClass="h-6 justify-center"
      indicatorClass="h-1 rounded-full bg-input"
      rangeClass="rounded-full bg-primary"
      thumbClass="size-4 rounded-full border border-border bg-background shadow-card"
    />
  );
}

/** A text field of several lines, `rows` of them high (3). */
export function Textarea(props: { value?: string; placeholder?: string; rows?: number; onChange?: (text: string) => void }) {
  return (
    <BaseInput
      multiline
      class="px-2.5 py-2 rounded-(--radius-ui) border border-border text-foreground"
      style={{ ...textStyle("base"), minHeight: uiText(13 * 1.45) * (props.rows ?? 3) + 18 }}
      value={props.value}
      placeholder={props.placeholder}
      onChange={props.onChange ? (e) => props.onChange?.(e.value) : undefined}
    />
  );
}

const WEEKDAYS = Array.from({ length: 7 }, (_, day) => new Date(2026, 1, 1 + day).toLocaleDateString(undefined, { weekday: "narrow" }));

/** A day picked from a month's calendar: `value` is "2026-12-27", "" for none. */
export function DatePicker(props: { value?: string; onChange: (day: string) => void; placeholder?: string; testID?: string }) {
  return (
    <BaseDatePicker
      value={props.value || null}
      onChange={(e) => props.onChange(typeof e.value === "string" ? e.value : "")}
      trigger={<Trigger says={props.value} placeholder={props.placeholder} testID={props.testID} />}
      popupClass={`${POPUP} p-3`}
      backdropClass="bg-overlay"
      headerClass="flex-row items-center justify-between pb-1"
      rowClass="flex-row"
      itemClass="group size-8 items-center justify-center rounded-(--radius-xs) hover:bg-accent selected:bg-primary data-outside:opacity-40"
      renderItem={(item) => (
        <NshText class={`text-(length:--text-ui) ${item.kind === "weekday" ? "text-muted-foreground" : item.today ? "font-semibold text-primary-text" : "text-foreground"} group-selected:text-primary-foreground`}>
          {item.kind === "previous" ? "‹" : item.kind === "next" ? "›" : item.kind === "weekday" ? WEEKDAYS[item.value] : item.value}
        </NshText>
      )}
    />
  );
}

/** A dialog over the page while `open`. */
export function Dialog(props: { open: boolean; onClose: () => void; title?: string; width?: number; children?: Children }) {
  return (
    <BaseDialog open={props.open} onOpenChange={(e) => e.open || props.onClose()} animation="fade" class="m-auto gap-3 rounded-(--radius-lg) border border-popover-edge bg-popover p-5 shadow-dialog" style={{ width: props.width ?? 400, maxWidth: "90%" }} backdropClass="bg-overlay">
      {props.title ? <Heading level="h3" text={props.title} /> : null}
      {props.children}
    </BaseDialog>
  );
}

/** A panel sliding in from an edge while `open` (`right`). */
export function Drawer(props: { open: boolean; onClose: () => void; side?: "bottom" | "right" | "left" | "top"; title?: string; children?: Children }) {
  const across = props.side === "bottom" || props.side === "top";
  return (
    <BaseSheet open={props.open} side={props.side ?? "right"} onOpenChange={(e) => e.open || props.onClose()} popupClass={`gap-3 bg-popover p-5 shadow-dialog ${across ? "" : "w-[320px] max-w-[85%]"}`} backdropClass="bg-overlay">
      {props.title ? <Heading level="h3" text={props.title} /> : null}
      {props.children}
    </BaseSheet>
  );
}

/** A button opening a card with its children. */
export function Popover(props: { trigger: string; children?: Children; testID?: string }) {
  return (
    <BasePopover
      popupClass={`${POPUP} gap-2 p-3`}
      trigger={<BaseButton class={BUTTON.outline} style={{ borderRadius: radius(8) }} testID={props.testID}><NshText class={BUTTON_TEXT.outline}>{props.trigger}</NshText></BaseButton>}
    >
      {props.children}
    </BasePopover>
  );
}

/** Its children, with `content` shown over them when hovered. */
export function Tooltip(props: { content: string; children?: Children }) {
  return (
    <View tooltip={<BaseTooltip class="rounded-(--radius-xs) bg-foreground px-2 py-1"><NshText class="text-background" style={textStyle("xs")}>{props.content}</NshText></BaseTooltip>}>
      {props.children}
    </View>
  );
}

/** A column of a `DataTable`: which of a row's fields, its title and width. */
export type TableColumn = { key: string; title?: string; width?: number; align?: "start" | "center" | "end" };

/** Rows of records under their titles, any number of them: it scrolls in
 * the height its `className` gives it (`h-80`). `sortable`: by a title's press. */
export function DataTable<T extends object>(props: DataTableProps<T>) {
  const sort = signal<{ key: string; direction?: "ascending" | "descending" } | null>(null);
  const rows = () => {
    const by = sort();
    if (!by) return props.data;
    const of = (row: T) => (row as Record<string, unknown>)[by.key] as string | number;
    const turn = by.direction === "descending" ? -1 : 1;
    return [...props.data].sort((a, b) => (of(a) === of(b) ? 0 : of(a) > of(b) ? turn : -turn));
  };
  return (
    <BaseDataTable
      class={props.className ?? "h-60"}
      data={rows()}
      columns={props.columns.map((column) => ({ ...column, sortable: props.sortable, grow: column.width ? null : 1 }))}
      sort={sort()}
      onSortChange={(e) => sort.set(e.sort)}
      onRowPress={props.onRowPress ? (e) => props.onRowPress?.(rows()[e.row]) : undefined}
      classes={{
        root: "rounded-(--radius-md) border border-border",
        header: "border-b border-border bg-muted",
        headerCell: "px-3 justify-center text-(length:--text-ui) font-medium text-muted-foreground",
        cell: "px-3 justify-center text-(length:--text-ui) text-foreground",
        row: "border-b border-border",
        rowHover: "bg-accent",
      }}
    />
  );
}
type DataTableProps<T> = { data: T[]; columns: TableColumn[]; sortable?: boolean; className?: string; onRowPress?: (row: T) => void };

/** On or off, in atomd's colors. */
export function Switch(props: { checked: boolean; onChange: (on: boolean) => void; label?: string }) {
  return (
    <BaseSwitch
      class="w-9 h-5"
      trackClass="w-9 h-5 p-0.5 rounded-(--radius-full) bg-input checked:bg-primary transition-colors"
      thumbClass="size-4 rounded-(--radius-full) bg-background checked:translate-x-4 transition-transform"
      checked={props.checked}
      onChange={(e) => props.onChange(e.checked)}
      accessibilityLabel={props.label ?? null}
    />
  );
}

/** A checkbox with its label beside it; pressing the label checks it too. */
export function Checkbox(props: { checked: boolean; onChange: (on: boolean) => void; label?: string }) {
  return (
    <View class="flex-row items-center gap-2">
      <BaseCheckbox
        checked={props.checked}
        onChange={(e) => props.onChange(e.checked)}
        accessibilityLabel={props.label ?? null}
        indicatorClass="size-4 items-center justify-center rounded-(--radius-xs) border border-checkbox-border checked:border-primary checked:bg-primary"
        indicator={props.checked ? <Mark points={CHECK} color="primary-foreground" /> : undefined}
      />
      {props.label ? (
        <View class="shrink" onPress={() => props.onChange(!props.checked)}>
          <NshText class="text-foreground" style={textStyle("base")}>{props.label}</NshText>
        </View>
      ) : null}
    </View>
  );
}

/** How far something is: `value` of `max` (100). */
export function Progress(props: { value: number; max?: number; label?: string }) {
  return (
    <BaseProgress
      value={(props.value / (props.max ?? 100)) * 100}
      accessibilityLabel={props.label ?? null}
      trackClass="h-2 rounded-(--radius-full) bg-muted"
      indicatorClass="h-2 rounded-(--radius-full) bg-primary"
    />
  );
}

const BADGE = {
  default: ["bg-primary", "text-primary-foreground"],
  secondary: ["bg-secondary", "text-secondary-foreground"],
  outline: ["border border-border", "text-foreground"],
  destructive: ["bg-destructive/15", "text-destructive"],
  success: ["bg-success/15", "text-success"],
  warning: ["bg-callout-warning/15", "text-callout-warning"],
} as const;

/** A small status label (`secondary`). */
export function Badge(props: { text: string; variant?: keyof typeof BADGE }) {
  const [fill, ink] = BADGE[props.variant ?? "secondary"];
  return (
    <View class={`self-start px-2 py-0.5 ${fill}`} style={{ borderRadius: pill() }}>
      <NshText class={ink} style={textStyle("xs")}>{props.text}</NshText>
    </View>
  );
}

const ALERT = {
  info: "text-foreground",
  success: "text-success",
  warning: "text-callout-warning",
  error: "text-destructive",
} as const;

/** A notice in the page: a title and a message, in the color of its `type` (`info`). */
export function Alert(props: { title?: string; message?: string; type?: keyof typeof ALERT }) {
  return (
    <View class="gap-0.5 border border-border bg-card px-3 py-2.5" style={{ borderRadius: radius(10) }}>
      {props.title ? <NshText class={`font-medium ${ALERT[props.type ?? "info"]}`} style={textStyle("base")}>{props.title}</NshText> : null}
      {props.message ? <NshText class="text-muted-foreground" style={textStyle("sm")}>{props.message}</NshText> : null}
    </View>
  );
}

/** A grey shape where something is loading. */
export function Skeleton(props: { height?: number }) {
  return <View class="bg-muted" style={{ height: props.height ?? 18, borderRadius: radius(4) }} />;
}

/** What shows where there is nothing yet: a title and a line under it. */
export function Empty(props: { title: string; text?: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-1 p-6">
      <NshText class="font-medium text-foreground" style={textStyle("base")}>{props.title}</NshText>
      {props.text ? <NshText class="text-(length:--text-ui) text-muted-foreground">{props.text}</NshText> : null}
    </View>
  );
}
