import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FILTER, arrange } from "../../src/ui/readerFeed";
import { clearVisitFilter, drawVisitChip, openFeedFor, setVisitFilter, visitFilter, visitedFilter } from "../../src/ui/readerVisitFilter";
import { setReaderMode, useReaderMode } from "../../src/ui/readerMode";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 4: "Open in Feed" shows one blyg's posts for this visit only. The filter lives in memory, is never saved (the saved, synced Feed filter is untouched), and is cleared by
// "Show all", by leaving the Feed, by switching back to the Digest and by closing the leaf.
const post = (id: string, source: string): ReadingPost => ({
  subscriptionId: source, subscriptionTitle: source, origin: null, remoteId: id.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2030-03-10T10:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null,
});
beforeEach(() => clearVisitFilter());

describe("the temporary visit filter", () => {
  it("overrides the source for this visit without changing the saved filter object", () => {
    const saved = { ...DEFAULT_FILTER };
    expect(visitedFilter(saved)).toBe(saved); // nothing active: the same object
    setVisitFilter({ source: "s-fern", name: "Fern Notes" });
    const shown = visitedFilter(saved);
    expect(shown).toMatchObject({ source: "s-fern", sort: "newest" });
    expect(saved).toEqual(DEFAULT_FILTER); // never mutated: nothing to save
    const rows = [post("a", "s-fern"), post("b", "s-moss"), post("c", "s-fern")];
    expect(arrange(rows, shown).map((p) => p.remoteId.slice(0, 1))).toEqual(["a", "c"]);
    expect(arrange(rows, saved)).toHaveLength(3);
  });
  it("is cleared by clearVisitFilter, and the chip's 'Show all' clears it and redraws", () => {
    setVisitFilter({ source: "s-fern", name: "Fern Notes" });
    const made: Array<{ tag: string; text: string; handlers: Array<() => void> }> = [];
    const el = (tag: string, text = ""): { tag: string; text: string; handlers: Array<() => void>; createSpan: unknown; createEl: unknown } => {
      const e = { tag, text, handlers: [] as Array<() => void>, createSpan: (o: { text: string }) => el("span", o.text), createEl: (t: string, o: { text: string }) => el(t, o.text), addEventListener: (_: string, f: () => void) => void e.handlers.push(f) };
      made.push(e);
      return e;
    };
    const root = { createDiv: () => el("div") } as unknown as HTMLElement;
    const redraw = vi.fn();
    drawVisitChip(root, redraw);
    expect(made.map((m) => m.text).join("")).toBe("Showing Fern Notes only · Show all");
    made.find((m) => m.text === "Show all")?.handlers[0]?.();
    expect(visitFilter()).toBeNull();
    expect(redraw).toHaveBeenCalled();
    made.length = 0;
    drawVisitChip(root, redraw); // nothing active: nothing drawn
    expect(made).toHaveLength(0);
  });
  it("openFeedFor sets the filter and shows the Feed in the leaf; switching the mode to the Digest clears it", async () => {
    const leaf = { setViewState: vi.fn(() => Promise.resolve()) };
    await openFeedFor(leaf as never, { id: "s-fern", name: "Fern Notes" });
    expect(visitFilter()).toEqual({ source: "s-fern", name: "Fern Notes" });
    expect(leaf.setViewState).toHaveBeenCalledWith({ type: "blyg-reader", active: true });
    useReaderMode({ get: () => "feed", set: () => undefined }, async () => undefined);
    setReaderMode("digest");
    expect(visitFilter()).toBeNull();
  });
  it("is wired into the Feed (a filtered list, the stepping order, the chip, closing) without touching the saved filter", () => {
    const view = readFileSync("src/ui/ReaderView.ts", "utf8");
    expect(view).toContain("arrange(posts, visitedFilter(this.filter), this.mineIds)");
    expect(view).toContain("arrange(this.data.posts, visitedFilter(this.filter), this.mineIds)");
    expect(view).toContain("drawVisitChip(col,");
    expect(view).toMatch(/onClose\(\)[^]*clearVisitFilter\(\)/);
    expect(view).toContain("void this.host.setFilter({ ...this.filter })"); // the only save, of the saved filter
    expect(view.match(/visitFilter\(|setVisitFilter\(/g)).toBeNull(); // the Feed only reads the visit through visitedFilter
  });
});
