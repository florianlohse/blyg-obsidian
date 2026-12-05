// "Make thread", "New fragment / thread" from a selection, and "Choose hoppers", path by path (src/app/noteCommands.ts). Before the slice this code sat inside main.ts.
import { describe, expect, it } from "vitest";
import { chooseHoppersForNote, makeThread, newItem, type ExtractEditor, type HoppersDeps, type MakeThreadDeps, type MakeThreadFile, type NewItemDeps, type RouteMode } from "../../src/app/noteCommands";
import { TM } from "../../src/app/threadMessages";
import { M } from "../../src/publish/messages";
import type { StudioHopper } from "../../src/studio/types";

// ---- Make thread ----
const FILE: MakeThreadFile = { extension: "md", basename: "Fragment 2026-12-05 2200", folder: "Blyg/" };

function threadRig(over: Partial<MakeThreadDeps<MakeThreadFile>> = {}) {
  const r = { notices: [] as string[], set: 0, renames: [] as string[], taken: new Set<string>(), refreshed: 0, deps: undefined as unknown as MakeThreadDeps<MakeThreadFile> };
  r.deps = {
    activeFile: () => FILE, routeMode: () => "blyg", id: () => undefined, kind: () => "fragment",
    setThread: async () => void r.set++, exists: (p) => r.taken.has(p), rename: async (_f, p) => void r.renames.push(p),
    refreshPanels: () => void r.refreshed++, notify: (t) => void r.notices.push(t), ...over,
  };
  return r;
}

describe("Make thread", () => {
  it("a note with no id becomes a thread, an automatic name follows, the panels redraw", async () => {
    const r = threadRig();
    await makeThread(r.deps);
    expect(r.set).toBe(1);
    expect(r.renames).toEqual(["Blyg/Thread 2026-12-05 2200.md"]);
    expect(r.notices).toEqual([TM.nowThread]);
    expect(r.refreshed).toBe(1);
  });
  it("a name that is taken gets the next free one", async () => {
    const r = threadRig();
    r.taken.add("Blyg/Thread 2026-12-05 2200.md");
    await makeThread(r.deps);
    expect(r.renames).toHaveLength(1);
    expect(r.renames[0]).not.toBe("Blyg/Thread 2026-12-05 2200.md");
  });
  it("a name the user chose is kept", async () => {
    const r = threadRig({ activeFile: () => ({ ...FILE, basename: "My essay" }) });
    await makeThread(r.deps);
    expect([r.set, r.renames]).toEqual([1, []]);
  });
  it("a failed rename still leaves a thread and says so as usual", async () => {
    const r = threadRig({ rename: async () => { throw new Error("busy"); } });
    await makeThread(r.deps);
    expect(r.set).toBe(1);
    expect(r.notices).toEqual([TM.nowThread]);
  });
  it("no open note: asks to open one", async () => {
    const r = threadRig({ activeFile: () => null });
    await makeThread(r.deps);
    expect(r.notices).toEqual([TM.openNoteFirst]);
    expect(r.set).toBe(0);
  });
  it("refuses outside a Blyg or Studio folder, for a non-note file, and for a thread already", async () => {
    for (const over of [{ routeMode: () => "plain" as RouteMode }, { routeMode: () => null as RouteMode }, { activeFile: () => ({ ...FILE, extension: "png" }) }, { kind: () => "thread" }]) {
      const r = threadRig(over);
      await makeThread(r.deps);
      expect(r.set).toBe(0);
      expect(r.notices).toHaveLength(1);
      expect(r.notices[0]).not.toBe(TM.nowThread);
    }
  });
  it("works in a Studio folder too, and refuses a note that has an id (it is published as a fragment)", async () => {
    const a = threadRig({ routeMode: () => "studio" });
    await makeThread(a.deps);
    expect(a.set).toBe(1);
    const b = threadRig({ id: () => "abc123fakeid" });
    await makeThread(b.deps);
    expect(b.set).toBe(0);
  });
});

// ---- A new item from the selection ----
function editorOf(text: string, sel: { from: [number, number]; to: [number, number] }, selected: string) {
  const lines = text.split("\n");
  const replaced: string[] = [];
  const editor: ExtractEditor = { getSelection: () => selected, getCursor: (w) => ({ line: (w === "from" ? sel.from : sel.to)[0], ch: (w === "from" ? sel.from : sel.to)[1] }), getLine: (n) => lines[n] ?? "", replaceSelection: (t) => void replaced.push(t) };
  return { editor, replaced };
}

function itemRig(selected: string, over: Partial<NewItemDeps> = {}, text = "Before. Moved words. After.", sel: { from: [number, number]; to: [number, number] } = { from: [0, 8], to: [0, 20] }) {
  const ed = editorOf(text, sel, selected);
  const r = { ...ed, notices: [] as string[], empties: [] as string[], made: [] as Array<{ kind: string; body: string }>, deps: undefined as unknown as NewItemDeps };
  r.deps = {
    view: () => ({ path: "Blyg/Note.md", editor: ed.editor }), createEmpty: async (k) => void r.empties.push(k),
    routeMode: () => "blyg", declaredKind: () => "thread", hasId: () => false,
    makeFile: async (k, body) => (r.made.push({ kind: k, body }), { basename: "Thread new", path: "Blyg/Thread new.md" }),
    linkText: (f, from) => `LINK(${f.path}@${from})`, fragmentCharCap: () => 300, notify: (t) => void r.notices.push(t), ...over,
  };
  return r;
}

describe("New fragment / thread from a selection", () => {
  it("with nothing selected, or no editor, a new empty item is made", async () => {
    const a = itemRig("  ");
    await newItem(a.deps, "fragment");
    expect(a.empties).toEqual(["fragment"]);
    const b = itemRig("x", { view: () => null });
    await newItem(b.deps, "thread");
    expect(b.empties).toEqual(["thread"]);
  });
  it("moves the selection into the new item and embeds it where it was, between blank lines when text surrounds it", async () => {
    const r = itemRig("Moved words.");
    await newItem(r.deps, "thread");
    expect(r.made).toHaveLength(1);
    expect(r.made[0]?.body).toContain("Moved words.");
    expect(r.replaced).toEqual(["\n\n![[LINK(Blyg/Thread new.md@Blyg/Note.md)]]\n\n"]);
    expect(r.notices).toHaveLength(1);
    expect(r.notices[0]).toContain(TM.extractDone("Thread new", 12));
    expect(r.notices[0]).toContain(TM.extractPublishFirst); // the note is in a Blyg folder
  });
  it("a whole-line selection is embedded with no extra blank lines", async () => {
    const r = itemRig("Everything", {}, "Everything", { from: [0, 0], to: [0, 10] });
    await newItem(r.deps, "thread");
    expect(r.replaced).toEqual(["![[LINK(Blyg/Thread new.md@Blyg/Note.md)]]"]);
  });
  it("a fragment longer than the cap still moves, with a warning", async () => {
    const long = "x".repeat(301);
    const r = itemRig(long, { fragmentCharCap: () => 300 });
    await newItem(r.deps, "fragment");
    expect(r.notices[0]).toContain(TM.extractTooLong(301, 300));
  });
  it("a plain folder note offers no publish-first line", async () => {
    const r = itemRig("Moved words.", { routeMode: () => null });
    await newItem(r.deps, "thread");
    expect(r.notices[0]).not.toContain(TM.extractPublishFirst);
  });
  it("refuses, moving nothing, from a plain-route note, from a fragment, and from a published fragment", async () => {
    const cases: Array<[Partial<NewItemDeps>, string]> = [
      [{ routeMode: () => "plain" }, TM.extractPlain],
      [{ declaredKind: () => "fragment" }, TM.extractFragment],
      [{ declaredKind: () => "fragment", hasId: () => true }, TM.extractPublishedFragment],
    ];
    for (const [over, notice] of cases) {
      const r = itemRig("Moved words.", over);
      await newItem(r.deps, "thread");
      expect(r.notices).toEqual([notice]);
      expect(r.made).toEqual([]);
      expect(r.replaced).toEqual([]);
    }
  });
  it("when the new note cannot be made the selection stays where it is", async () => {
    const r = itemRig("Moved words.", { makeFile: async () => null });
    await newItem(r.deps, "thread");
    expect(r.replaced).toEqual([]);
    expect(r.notices).toEqual([]);
  });
});

// ---- Hoppers ----
const H = (name: string, slug: string | null = null): StudioHopper => ({ id: name, name, slug, public: false });

function hopRig(over: Partial<HoppersDeps<{ extension: string }>> = {}) {
  const r = { notices: [] as string[], warns: [] as string[], shown: [] as unknown[], written: [] as string[][], asked: [] as Array<{ current: string[]; unknown: string[] }>, refreshed: 0, deps: undefined as unknown as HoppersDeps<{ extension: string }> };
  r.deps = {
    activeFile: () => ({ extension: "md" }), inStudioRoute: () => true,
    list: async () => ({ ok: true, hoppers: [H("Essays", "essays"), H("Notes")] }), current: () => ["essays", "Gone"],
    choose: async (_h, current, unknown) => (r.asked.push({ current, unknown }), ["Notes"]),
    write: async (_f, names) => void r.written.push(names), show: (o) => void r.shown.push(o), warn: (l) => void r.warns.push(l),
    refreshPanels: () => void r.refreshed++, notify: (t) => void r.notices.push(t), ...over,
  };
  return r;
}

describe("Choose hoppers", () => {
  it("offers the Studio's hoppers, marks names it does not know (a slug counts as known), writes the choice and says which", async () => {
    const r = hopRig();
    await chooseHoppersForNote(r.deps);
    expect(r.asked).toEqual([{ current: ["essays", "Gone"], unknown: ["Gone"] }]);
    expect(r.written).toEqual([["Notes"]]);
    expect(r.notices).toEqual([M.hoppersPicked(["Notes"])]);
    expect(r.refreshed).toBe(1);
  });
  it("a property that is not a list counts as none chosen", async () => {
    const r = hopRig({ current: () => 7 });
    await chooseHoppersForNote(r.deps);
    expect(r.asked).toEqual([{ current: [], unknown: [] }]);
  });
  it("outside a Studio folder or with no note: says to open one, asks the Studio nothing", async () => {
    for (const over of [{ activeFile: () => null }, { activeFile: () => ({ extension: "png" }) }, { inStudioRoute: () => false }]) {
      let listed = false;
      const r = hopRig({ ...over, list: async () => ((listed = true), { ok: true as const, hoppers: [] }) });
      await chooseHoppersForNote(r.deps);
      expect(r.notices).toEqual(["Open a note in a Studio folder first."]);
      expect(listed).toBe(false);
    }
  });
  it("a Studio that cannot list its hoppers: the outcome is shown", async () => {
    const outcome = { status: "refused" as const, notices: ["No Studio."] };
    const r = hopRig({ list: async () => ({ ok: false, outcome }) });
    await chooseHoppersForNote(r.deps);
    expect(r.shown).toEqual([outcome]);
    expect(r.asked).toEqual([]);
  });
  it("a closed window changes nothing", async () => {
    const r = hopRig({ choose: async () => null });
    await chooseHoppersForNote(r.deps);
    expect([r.written, r.notices, r.refreshed]).toEqual([[], [], 0]);
  });
  it("a failed write is logged and told, and the panels still redraw", async () => {
    const r = hopRig({ write: async () => { throw new Error("locked"); } });
    await chooseHoppersForNote(r.deps);
    expect(r.warns).toEqual(["writing blyg_hoppers failed: locked"]);
    expect(r.notices).toEqual(["The note's hoppers could not be written. Try again."]);
    expect(r.refreshed).toBe(1);
  });
});
