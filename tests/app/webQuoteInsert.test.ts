// "Insert web quote": when the block is written and when it is not (src/app/webQuoteInsert.ts). The placement rules are tests/webquote*.test.ts (core/webQuote).
import { describe, expect, it } from "vitest";
import { insertWebQuote, type WebQuoteDeps, type WebQuoteEditor } from "../../src/app/webQuoteInsert";

function rig(text = "Line one\nLine two", over: { editing?: boolean; open?: boolean; still?: boolean; selection?: string } = {}) {
  const r = { value: text, ranges: [] as Array<{ text: string; from: unknown; to: unknown }>, cursor: undefined as unknown, notices: [] as string[], opened: [] as string[], insert: undefined as ((b: string) => boolean) | undefined, still: over.still ?? true, deps: undefined as unknown as WebQuoteDeps };
  const editor: WebQuoteEditor = {
    getCursor: (w) => (w === "from" ? { line: 0, ch: 4 } : { line: 0, ch: 8 }),
    getSelection: () => over.selection ?? "one",
    getValue: () => r.value,
    replaceRange: (t, f, to) => void r.ranges.push({ text: t, from: f, to }),
    setCursor: (p) => void (r.cursor = p),
  };
  r.deps = {
    view: () => (over.open === false ? null : { editing: over.editing ?? true, editor, stillOpen: () => r.still }),
    open: (selection, insert) => void (r.opened.push(selection), (r.insert = insert)),
    notify: (t) => void r.notices.push(t),
  };
  return r;
}

describe("Insert web quote", () => {
  it("opens the window on the selection", () => {
    const r = rig();
    insertWebQuote(r.deps);
    expect(r.opened).toEqual(["one"]);
    expect(r.notices).toEqual([]);
  });
  it("needs an open note in editing view", () => {
    for (const over of [{ open: false }, { editing: false }]) {
      const r = rig("x", over);
      insertWebQuote(r.deps);
      expect(r.opened).toEqual([]);
      expect(r.notices).toEqual(["Open a note in editing view first. The quote is written into the open note."]);
    }
  });
  it("when confirmed, writes the block where the selection was (the range read when the command started) and moves the cursor past it", () => {
    const r = rig();
    insertWebQuote(r.deps);
    expect(r.insert?.("> quoted")).toBe(true);
    expect(r.ranges).toHaveLength(1);
    expect(r.ranges[0]?.text).toContain("> quoted");
    expect(r.ranges[0]?.from).toEqual({ line: 0, ch: 4 });
    expect(r.cursor).toBeDefined();
  });
  it("if the open note changed while the window was open, nothing is written and the draft is kept", () => {
    const r = rig();
    insertWebQuote(r.deps);
    r.still = false;
    expect(r.insert?.("> quoted")).toBe(false);
    expect(r.ranges).toEqual([]);
    expect(r.notices).toEqual(["The open note changed, so nothing was inserted. Your draft is kept."]);
  });
});
