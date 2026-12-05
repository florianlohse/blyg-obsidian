// "Insert quote" and "Insert item link" in a note of a Blyg or Studio folder, path by path (src/app/githubInsert.ts). Before the slice this code sat inside main.ts.
import { describe, expect, it } from "vitest";
import { insertItemLink, insertQuote, type GithubInsertDeps, type InsertNote } from "../../src/app/githubInsert";
import { TM } from "../../src/app/threadMessages";
import type { PickerCandidate } from "../../src/app/threadCommands";

const NOTE: InsertNote = { path: "Blyg/Thread.md", extension: "md" };
const ITEM: PickerCandidate = { id: "abc123fakeid", path: "Blyg/Item.md", name: "Item", excerpt: "First words" };
const QUOTABLE = { ok: true as const, id: "abc123fakeid", version: 1, kind: "fragment" as const, html: "<p>One.</p>", text: "One." };

function rig(over: Partial<GithubInsertDeps> = {}) {
  const r = { notices: [] as string[], replaced: [] as string[], blocks: [] as Array<{ block: string; kind: string }>, shown: [] as unknown[], studio: [] as string[], asked: [] as Array<string | undefined>, deps: undefined as unknown as GithubInsertDeps };
  r.deps = {
    note: () => NOTE, routeMode: () => "blyg", kindOf: () => "thread",
    studioQuote: async (n) => void r.studio.push(`quote:${n.path}`), studioLink: async (n) => void r.studio.push(`link:${n.path}`),
    candidates: async () => [ITEM], pickItem: async (_c, placeholder) => (r.asked.push(placeholder), ITEM),
    fetchQuotable: async () => QUOTABLE, choosePassage: async () => null,
    linkText: (f, from) => `LINK(${f.path}@${from})`, replaceSelection: (t) => void r.replaced.push(t),
    putBlock: (block, choice) => void r.blocks.push({ block, kind: choice.kind }), notify: (t) => void r.notices.push(t), show: (o) => void r.shown.push(o), ...over,
  };
  return r;
}

describe("Insert quote", () => {
  it("no open note: nothing happens", async () => {
    const r = rig({ note: () => null });
    await insertQuote(r.deps);
    expect(r.notices).toEqual([]);
  });
  it("refuses outside a Blyg or Studio folder and for a non-note file", async () => {
    for (const over of [{ routeMode: () => "plain" as const }, { routeMode: () => null }, { note: () => ({ path: "a.png", extension: "png" }) }]) {
      const r = rig(over);
      await insertQuote(r.deps);
      expect(r.notices).toEqual([TM.quotesNeedBlygFolder]);
    }
  });
  it("refuses a note that is not a thread", async () => {
    for (const kind of ["fragment", undefined]) {
      const r = rig({ kindOf: () => kind });
      await insertQuote(r.deps);
      expect(r.notices).toEqual([TM.notAThread]);
    }
  });
  it("a note in a Studio folder goes to the Studio's own flow", async () => {
    const r = rig({ routeMode: () => "studio" });
    await insertQuote(r.deps);
    expect(r.studio).toEqual(["quote:Blyg/Thread.md"]);
    expect(r.asked).toEqual([]);
  });
  it("no published item to quote: says so", async () => {
    const r = rig({ candidates: async () => [] });
    await insertQuote(r.deps);
    expect(r.notices).toEqual([TM.nothingToQuote]);
  });
  it("a closed picker or a closed window changes nothing", async () => {
    const a = rig({ pickItem: async () => null });
    await insertQuote(a.deps);
    const b = rig();
    await insertQuote(b.deps);
    expect([a.replaced, a.blocks, b.replaced, b.blocks]).toEqual([[], [], [], []]);
  });
  it("text that cannot be read: the outcome is shown", async () => {
    const outcome = { status: "refused" as const, notices: ["Not deployed yet."] };
    const r = rig({ fetchQuotable: async () => ({ ok: false, outcome }) });
    await insertQuote(r.deps);
    expect(r.shown).toEqual([outcome]);
    expect(r.notices).toEqual([TM.reading]);
  });
  it("the whole item goes in as a block that embeds the note by its link text", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "whole" }) });
    await insertQuote(r.deps);
    expect(r.blocks).toEqual([{ block: "![[LINK(Blyg/Item.md@Blyg/Thread.md)]]", kind: "whole" }]);
  });
  it("a passage goes in quoted, with the note as its source", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "One." }) });
    await insertQuote(r.deps);
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0]?.block).toContain("One.");
    expect(r.blocks[0]?.block).toContain("LINK(Blyg/Item.md@Blyg/Thread.md)");
  });
  it("the window's link button inserts a link", async () => {
    const r = rig({ choosePassage: async () => "link" });
    await insertQuote(r.deps);
    expect(r.replaced).toEqual(["[[LINK(Blyg/Item.md@Blyg/Thread.md)]]"]);
    expect(r.notices.at(-1)).toBe(TM.linkInserted);
  });
  it("a passage that cannot be quoted exactly, and an empty one, say why and insert nothing", async () => {
    const a = rig({ choosePassage: async () => ({ kind: "passage", selected: "see https://a.example/x_y_z_" }) });
    await insertQuote(a.deps);
    expect(a.notices.at(-1)).toBe(TM.cannotQuote);
    const b = rig({ choosePassage: async () => ({ kind: "passage", selected: " " }) });
    await insertQuote(b.deps);
    expect(b.notices.at(-1)).toBe(TM.selectFirst);
    expect([a.blocks, b.blocks]).toEqual([[], []]);
  });
});

describe("Insert item link", () => {
  it("links the picked item and says so, with its own placeholder in the picker", async () => {
    const r = rig();
    await insertItemLink(r.deps);
    expect(r.replaced).toEqual(["[[LINK(Blyg/Item.md@Blyg/Thread.md)]]"]);
    expect(r.notices).toEqual([TM.linkInserted]);
    expect(r.asked).toEqual(["Choose a published item to link to…"]);
  });
  it("works in a fragment too (no thread needed)", async () => {
    const r = rig({ kindOf: () => "fragment" });
    await insertItemLink(r.deps);
    expect(r.replaced).toHaveLength(1);
  });
  it("no open note: nothing; wrong folder or file: says so", async () => {
    const none = rig({ note: () => null });
    await insertItemLink(none.deps);
    expect(none.notices).toEqual([]);
    for (const over of [{ routeMode: () => "plain" as const }, { note: () => ({ path: "a.png", extension: "png" }) }]) {
      const r = rig(over);
      await insertItemLink(r.deps);
      expect(r.notices).toEqual([TM.linksNeedBlygFolder]);
    }
  });
  it("a Studio folder goes to the Studio's own flow", async () => {
    const r = rig({ routeMode: () => "studio" });
    await insertItemLink(r.deps);
    expect(r.studio).toEqual(["link:Blyg/Thread.md"]);
  });
  it("no published items: says so; a closed picker changes nothing", async () => {
    const a = rig({ candidates: async () => [] });
    await insertItemLink(a.deps);
    expect(a.notices).toEqual([TM.nothingToQuote]);
    const b = rig({ pickItem: async () => null });
    await insertItemLink(b.deps);
    expect([b.replaced, b.notices]).toEqual([[], []]);
  });
});
