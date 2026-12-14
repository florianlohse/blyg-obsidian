// #403: what the panel knows about a selection (src/app/panelSelection.ts): the same rules `newItem` uses, read without moving anything.
import { describe, expect, it } from "vitest";
import { readPanelSelection, selectionLook, type PanelSelection } from "../../src/app/panelSelection";

const deps = (text: string, over: { route?: "blyg" | "plain" | "studio" | null; kind?: "fragment" | "thread"; hasId?: boolean; cap?: number } = {}) => ({
  view: () => ({ path: "Notes/a.md", editor: { getSelection: () => text, getCursor: () => ({ line: 0, ch: 0 }), getLine: () => "", replaceSelection: () => {} } }),
  routeMode: () => over.route ?? null,
  declaredKind: () => over.kind ?? "fragment",
  hasId: () => over.hasId ?? false,
  fragmentCharCap: () => over.cap ?? 2000,
});

describe("readPanelSelection", () => {
  it("nothing or only blanks selected, or no editor: null", () => {
    expect(readPanelSelection(deps(""))).toBeNull();
    expect(readPanelSelection(deps("  \n "))).toBeNull();
    expect(readPanelSelection({ ...deps("x"), view: () => null })).toBeNull();
  });
  it("counts the trimmed characters (as a fragment is measured) and the words", () => {
    expect(readPanelSelection(deps("\n  one two  three \n"))).toEqual({ chars: 14, words: 3, refusal: null, cap: 2000 });
  });
  it("an unrouted note may give text away; an essay, a fragment and a published fragment may not", () => {
    expect(readPanelSelection(deps("x", { route: null }))?.refusal).toBeNull();
    expect(readPanelSelection(deps("x", { route: "blyg", kind: "thread" }))?.refusal).toBeNull();
    expect(readPanelSelection(deps("x", { route: "plain" }))?.refusal).toBe("plain-route");
    expect(readPanelSelection(deps("x", { route: "studio", kind: "fragment" }))?.refusal).toBe("fragment");
    expect(readPanelSelection(deps("x", { route: "studio", kind: "fragment", hasId: true }))?.refusal).toBe("published-fragment");
  });
});

describe("selectionLook", () => {
  const sel = (over: Partial<PanelSelection>): PanelSelection => ({ chars: 100, words: 20, refusal: null, cap: 2000, ...over });
  it("no selection: nothing changes", () => {
    expect(selectionLook(null)).toEqual({ fragmentAccent: false, threadAccent: false, fragmentDisabled: false, line: "" });
  });
  it("exactly at the limit is still a fragment; one character over is not (the rule `newItem` applies)", () => {
    expect(selectionLook(sel({ chars: 2000 })).fragmentDisabled).toBe(false);
    expect(selectionLook(sel({ chars: 2001 })).fragmentDisabled).toBe(true);
  });
  it("uses the same counting unit as the limit: characters, not words", () => {
    const look = selectionLook(sel({ chars: 2500, words: 30 }));
    expect(look.line).toContain("30 words");
    expect(look.line).toContain("2,500 of 2,000 characters");
  });
});
