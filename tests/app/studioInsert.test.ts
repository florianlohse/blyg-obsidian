// "Insert link" and "Insert quote" in a Studio folder, path by path (src/app/studioInsert.ts). Before the slice this code sat inside main.ts and no test reached it.
import { describe, expect, it } from "vitest";
import { insertStudioLink, insertStudioQuote, type StudioInsertDeps } from "../../src/app/studioInsert";
import { TM } from "../../src/app/threadMessages";
import { M } from "../../src/publish/messages";
import type { StudioPick } from "../../src/studio/picker";

const pick = (over: Partial<StudioPick> = {}): StudioPick => ({ source: "studio", id: "abc123fakeid", kind: "fragment", title: "A title", detail: "Your Blyg", label: "Your Blyg", quotable: true, ...over } as StudioPick);
const QUOTABLE = { ok: true as const, id: "abc123fakeid", version: 1, kind: "fragment" as const, html: "<p>One.</p>", text: "One." };

function rig(over: Partial<StudioInsertDeps> = {}) {
  const r = { notices: [] as string[], replaced: [] as string[], blocks: [] as Array<{ block: string; kind: string }>, shown: [] as unknown[], deps: undefined as unknown as StudioInsertDeps };
  r.deps = {
    choose: async () => pick(),
    quotable: async () => QUOTABLE,
    choosePassage: async () => null,
    wholeRef: (p, from) => `WHOLE(${p.id}@${from})`,
    linkText: (path, from) => `LINK(${path}@${from})`,
    replaceSelection: (t) => void r.replaced.push(t),
    putBlock: (block, choice) => void r.blocks.push({ block, kind: choice.kind }),
    notify: (t) => void r.notices.push(t),
    show: (o) => void r.shown.push(o),
    ...over,
  };
  return r;
}

describe("Insert link", () => {
  it("writes the whole reference at the selection and says so", async () => {
    const r = rig();
    await insertStudioLink(r.deps, "Blyg/Thread.md");
    expect(r.replaced).toEqual(["[[WHOLE(abc123fakeid@Blyg/Thread.md)]]"]);
    expect(r.notices).toEqual([TM.studioLinkInserted]);
  });
  it("a closed picker changes nothing", async () => {
    const r = rig({ choose: async () => null });
    await insertStudioLink(r.deps, "x.md");
    expect(r.replaced).toEqual([]);
    expect(r.notices).toEqual([]);
  });
  it("an item of a blyg the Studio does not read is refused with the reason", async () => {
    const r = rig({ choose: async () => pick({ quotable: false }) });
    await insertStudioLink(r.deps, "x.md");
    expect(r.replaced).toEqual([]);
    expect(r.notices).toEqual([M.stubCannotQuote]);
  });
});

describe("Insert quote", () => {
  it("a closed picker or a closed window changes nothing", async () => {
    const a = rig({ choose: async () => null });
    await insertStudioQuote(a.deps, "x.md");
    const b = rig();
    await insertStudioQuote(b.deps, "x.md");
    for (const r of [a, b]) expect([r.replaced, r.blocks]).toEqual([[], []]);
  });
  it("an unreadable blyg is refused before the text is fetched", async () => {
    let fetched = false;
    const r = rig({ choose: async () => pick({ quotable: false }), quotable: async () => ((fetched = true), QUOTABLE) });
    await insertStudioQuote(r.deps, "x.md");
    expect(fetched).toBe(false);
    expect(r.notices).toEqual([M.stubCannotQuote]);
  });
  it("text that cannot be read: the outcome is shown, nothing is inserted", async () => {
    const outcome = { status: "refused" as const, notices: ["Not reachable."] };
    const r = rig({ quotable: async () => ({ ok: false, outcome }) });
    await insertStudioQuote(r.deps, "x.md");
    expect(r.shown).toEqual([outcome]);
    expect(r.blocks).toEqual([]);
    expect(r.notices).toEqual([TM.reading]);
  });
  it("the whole item goes in as a block written the way the note at `from` writes it", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "whole" }) });
    await insertStudioQuote(r.deps, "Blyg/Thread.md");
    expect(r.blocks).toEqual([{ block: "![[WHOLE(abc123fakeid@Blyg/Thread.md)]]", kind: "whole" }]);
  });
  it("a passage of a published item is written with the id and label", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "One." }) });
    await insertStudioQuote(r.deps, "x.md");
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0]?.kind).toBe("passage");
    expect(r.blocks[0]?.block).toContain("abc123fakeid | Your Blyg");
    expect(r.blocks[0]?.block).toContain("One.");
  });
  it("a passage of an item that is a note of the vault is written with that note's link text", async () => {
    const r = rig({ choose: async () => pick({ source: "vault", path: "Blyg/Own.md", label: "" }), choosePassage: async () => ({ kind: "passage", selected: "One." }) });
    await insertStudioQuote(r.deps, "Blyg/Thread.md");
    expect(r.blocks[0]?.block).toContain("LINK(Blyg/Own.md@Blyg/Thread.md)");
  });
  it("the window's link button inserts a link, not a block", async () => {
    const r = rig({ choosePassage: async () => "link" });
    await insertStudioQuote(r.deps, "x.md");
    expect(r.replaced).toEqual(["[[WHOLE(abc123fakeid@x.md)]]"]);
    expect(r.blocks).toEqual([]);
    expect(r.notices.at(-1)).toBe(TM.studioLinkInserted);
  });
  it("a passage that cannot be quoted exactly says so and inserts nothing", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "see https://a.example/x_y_z_" }) });
    await insertStudioQuote(r.deps, "x.md");
    expect(r.blocks).toEqual([]);
    expect(r.notices.at(-1)).toBe(TM.cannotQuote);
  });
  it("an empty passage asks for a selection", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "  " }) });
    await insertStudioQuote(r.deps, "x.md");
    expect(r.blocks).toEqual([]);
    expect(r.notices.at(-1)).toBe(TM.selectFirst);
  });
});
