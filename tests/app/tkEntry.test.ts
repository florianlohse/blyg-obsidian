import { beforeEach, describe, expect, it, vi } from "vitest";

const notices: string[] = [];
vi.mock("obsidian", () => ({ Notice: class { constructor(m: string) { notices.push(m); } }, FuzzySuggestModal: class {}, editorLivePreviewField: {} }));
let pick: { model: string | null } | undefined = { model: "claude-opus-5-5" };
vi.mock("../../src/ui/TkModelPicker", () => ({ pickTkModel: async () => pick }));
import { registerTk, TK_MESSAGES } from "../../src/app/tkEntry";
import { defaultTkSettings } from "../../src/core/tkModels";

/** A one-document editor: offsets for positions are computed from lines. */
function fakeEditor(doc: string, from: number, to = from) {
  const st = { doc, from, to, transactions: 0 };
  const pos = (o: number) => { const before = st.doc.slice(0, o).split("\n"); return { line: before.length - 1, ch: before[before.length - 1]!.length }; };
  const off = (p: { line: number; ch: number }) => st.doc.split("\n").slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.ch;
  const editor = {
    getValue: () => st.doc,
    getSelection: () => st.doc.slice(st.from, st.to),
    getCursor: (which?: string) => pos(which === "from" ? st.from : st.to),
    posToOffset: off,
    offsetToPos: pos,
    transaction: (t: { changes: { from: { line: number; ch: number }; to: { line: number; ch: number }; text: string }[] }) => {
      st.transactions++;
      for (const c of t.changes) st.doc = st.doc.slice(0, off(c.from)) + c.text + st.doc.slice(off(c.to));
    },
  };
  return { st, editor: editor as never };
}

function setup(over: { clip?: string | Error } = {}) {
  const commands: Record<string, (e: never) => void> = {};
  let menu: ((m: unknown, e: unknown) => void) | undefined;
  const remembered: (string | null)[] = [];
  const plugin = {
    app: { workspace: { on: (_n: string, fn: typeof menu) => ((menu = fn), {}) } },
    addCommand: (c: { id: string; name: string; editorCallback: (e: never) => void }) => (commands[c.id] = c.editorCallback),
    registerEvent: () => {},
    registerEditorExtension: () => {},
    registerMarkdownPostProcessor: () => {},
  };
  registerTk(plugin as never, {
    tk: () => defaultTkSettings(),
    rememberModel: (id) => remembered.push(id),
    readClipboard: async () => { if (over.clip instanceof Error) throw over.clip; return over.clip ?? ""; },
  });
  const items = (editor: unknown): string[] => {
    const titles: string[] = [];
    menu?.({ addSeparator() {}, addItem: (f: (i: unknown) => void) => { const i = { setTitle: (t: string) => (titles.push(t), i), setIcon: () => i, onClick: () => i }; f(i); } }, editor);
    return titles;
  };
  return { commands, remembered, items };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { notices.length = 0; pick = { model: "claude-opus-5-5" }; });

describe("tk commands", () => {
  it("registers the four commands", () => {
    expect(Object.keys(setup().commands)).toEqual(["tk-mark-selection", "tk-paste-marked", "tk-change-model", "tk-remove-mark"]);
  });

  it("mark selection wraps with the chosen model in one transaction and remembers it", async () => {
    const { commands, remembered } = setup();
    const { st, editor } = fakeEditor("one two three", 4, 7);
    commands["tk-mark-selection"]!(editor);
    await flush();
    expect(st.doc).toBe("one [TK]impyrt claude-opus-5-5=two[/TK] three");
    expect(st.transactions).toBe(1);
    expect(remembered).toEqual(["claude-opus-5-5"]);
  });

  it("mark selection with 'No model named' writes no model", async () => {
    pick = { model: null };
    const { commands } = setup();
    const { st, editor } = fakeEditor("one two", 4, 7);
    commands["tk-mark-selection"]!(editor);
    await flush();
    expect(st.doc).toBe("one [TK]impyrt=two[/TK]");
  });

  it("mark with nothing selected says what to do and changes nothing", async () => {
    const { commands } = setup();
    const { st, editor } = fakeEditor("one two", 3);
    commands["tk-mark-selection"]!(editor);
    await flush();
    expect(notices).toEqual([TK_MESSAGES.selectFirst]);
    expect(st.doc).toBe("one two");
  });

  it("a cancelled picker changes nothing", async () => {
    pick = undefined;
    const { commands } = setup();
    const { st, editor } = fakeEditor("one two", 4, 7);
    commands["tk-mark-selection"]!(editor);
    await flush();
    expect(st.doc).toBe("one two");
  });

  it("a selection with an unmatched token is refused", async () => {
    const { commands } = setup();
    const { st, editor } = fakeEditor("a [/TK] b", 0, 9);
    commands["tk-mark-selection"]!(editor);
    await flush();
    expect(notices).toEqual([TK_MESSAGES.grammar]);
    expect(st.doc).toBe("a [/TK] b");
  });

  it("paste as AI-generated inserts a block on an empty line", async () => {
    const { commands } = setup({ clip: "  Pasted\r\ntext \n" });
    const { st, editor } = fakeEditor("A\n\nB", 2);
    commands["tk-paste-marked"]!(editor);
    await flush();
    expect(st.doc).toBe("A\n\n[TK]impyrt claude-opus-5-5=Pasted\ntext[/TK]\n\nB");
  });

  it("paste with an empty or unreadable clipboard inserts nothing", async () => {
    for (const clip of ["  \n", new Error("denied")]) {
      notices.length = 0;
      const { commands } = setup({ clip });
      const { st, editor } = fakeEditor("A", 1);
      commands["tk-paste-marked"]!(editor);
      await flush();
      expect(notices).toEqual([TK_MESSAGES.clipboardEmpty]);
      expect(st.doc).toBe("A");
    }
  });

  it("paste of text holding an unmatched [TK] is refused", async () => {
    const { commands } = setup({ clip: "x [TK] y" });
    const { st, editor } = fakeEditor("", 0);
    commands["tk-paste-marked"]!(editor);
    await flush();
    expect(notices).toEqual([TK_MESSAGES.grammar]);
    expect(st.doc).toBe("");
  });

  it("change model rewrites only the opener", async () => {
    pick = { model: "gpt-6.2-sol" };
    const { commands } = setup();
    const doc = "a [TK]impyrt claude-opus-5-5=x = y[/TK] b";
    const { st, editor } = fakeEditor(doc, 15);
    commands["tk-change-model"]!(editor);
    await flush();
    expect(st.doc).toBe("a [TK]impyrt gpt-6.2-sol=x = y[/TK] b");
    expect(st.transactions).toBe(1);
  });

  it("change model on a Studio-generated scope says so", async () => {
    const { commands } = setup();
    const { st, editor } = fakeEditor("[TK]summarize[=]x[/TK]", 5);
    commands["tk-change-model"]!(editor);
    await flush();
    expect(notices).toEqual([TK_MESSAGES.notImported]);
    expect(st.doc).toBe("[TK]summarize[=]x[/TK]");
  });

  it("change model and remove with the cursor outside a block say so", async () => {
    const { commands } = setup();
    for (const id of ["tk-change-model", "tk-remove-mark"]) {
      notices.length = 0;
      const { st, editor } = fakeEditor("plain [TK]impyrt=x[/TK]", 1);
      commands[id]!(editor);
      await flush();
      expect(notices).toEqual([TK_MESSAGES.noneHere]);
      expect(st.doc).toBe("plain [TK]impyrt=x[/TK]");
    }
  });

  it("remove leaves the text alone in place", () => {
    const { commands } = setup();
    const { st, editor } = fakeEditor("a [TK]impyrt m=hello[/TK] b", 10);
    commands["tk-remove-mark"]!(editor);
    expect(st.doc).toBe("a hello b");
    expect(st.transactions).toBe(1);
  });
});

describe("tk editor menu", () => {
  it("a selection offers Mark; a cursor in a block offers Change and Remove; elsewhere nothing", () => {
    const { items } = setup();
    expect(items(fakeEditor("one two", 0, 3).editor)).toEqual(["Mark as AI-generated…"]);
    expect(items(fakeEditor("[TK]impyrt=x[/TK]", 8).editor)).toEqual(["Change model…", "Remove AI-generated mark"]);
    expect(items(fakeEditor("[TK]todo[/TK]", 6).editor)).toEqual(["Remove AI-generated mark"]);
    expect(items(fakeEditor("one two", 3).editor)).toEqual([]);
  });
});
