// The SDK's own tests (not copied into plugins): what JSX compiles to.
import { expect, test } from "nsh/test";
import { Button, Column, Each, Table, Text, compile, inTurns, markdown } from "./index";

test("ids follow position and keys; a node in a prop is placed beside the tree", () => {
  const pressed: string[] = [];
  const { spec, handlers } = compile(
    <Column gap={4}>
      <Text>Hello</Text>
      {["a", "b"].map((k) => <Button key={k} label={k} onPress={() => pressed.push(k)} />)}
      <Table columns={["Name"]} rows={[[<Button label="Open" onPress={() => pressed.push("open")} />]]} />
    </Column>,
  );
  expect(spec.root).toBe("r.0");
  expect(spec.elements["r.0"].children).toEqual(["r.0.0", "r.0:a", "r.0:b", "r.0.3"]);
  expect(spec.elements["r.0:a"]).toEqual({ type: "Button", props: { label: "a" }, on: { press: { action: "emit" } } });
  const cell = (spec.elements["r.0.3"].props as { rows: { element: string }[][] }).rows[0][0].element;
  expect(spec.elements[cell]).toMatchObject({ type: "Button", props: { label: "Open" } });
  handlers.get("r.0:b")!.press[0](null, {} as never);
  handlers.get(cell)!.press[0](null, {} as never);
  expect(pressed).toEqual(["b", "open"]);
});

test("two items with one key are an error that says so", () => {
  expect(() => compile(<Column>{[1, 1].map((k) => <Text key={k}>x</Text>)}</Column>)).toThrow("different keys");
});

test("a long list is named, so the surface says to use Each", () => {
  const rows = (n: number) => <Column>{Array.from({ length: n }, (_, i) => <Text key={i}>{String(i)}</Text>)}</Column>;
  expect(compile(rows(200)).long).toBeUndefined();
  expect(compile(rows(300)).long).toEqual({ id: "r.0", count: 300 });
});

test("Each takes a loaded list: atomd keeps it and repeats one row", () => {
  const notes = [{ path: "a.md", title: "A" }, { path: "b.md", title: "B" }];
  const { spec } = compile(<Each of={notes}>{(n) => <Text text={n.show("title")} />}</Each>);
  const list = spec.elements[spec.root] as { repeat?: { statePath: string }; children?: string[] };
  expect(list.repeat?.statePath).toBe("/each:r.0");
  expect(spec.state?.["each:r.0"]).toEqual(notes);
  expect(list.children?.length).toBe(1);
});

test("front matter that YAML reads back as given", () => {
  expect(markdown({ title: "Plain words", tags: ["a", "two words"], n: 3, done: false, when: "2026-12-24", no: "yes", empty: [], skip: undefined }, "Body\n"))
    .toBe('---\ntitle: Plain words\ntags:\n  - a\n  - two words\nn: 3\ndone: false\nwhen: "2026-12-24"\nno: "yes"\nempty: []\n---\nBody\n');
  expect(markdown({ "a key": "x: y", nested: { a: 1 } })).toBe('---\n"a key": "x: y"\nnested: {"a":1}\n---\n');
});

test("work in turns runs every item in order", async () => {
  const seen: number[] = [];
  await inTurns([1, 2, 3], async (n) => { seen.push(n); });
  expect(seen).toEqual([1, 2, 3]);
});
