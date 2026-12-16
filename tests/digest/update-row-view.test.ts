import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { PastEdition } from "../../src/digest/history";
import type { ReadingPost } from "../../src/studio/reading";

// #404: a reply to a story of an earlier edition stands in that story's section as a small "Update" row.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const id = (k: string): string => k.padEnd(26, "x");
const p = (k: string, text: string, h: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: id(k), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - h * 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Gia", authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; cls: Set<string>; all(): El[] };
const reply = p("r1", "I tried this for a week.", 3, { isReply: true, authorName: "Jonas", stubTarget: { origin: "https://one.example.com/", id: id("old2") } });
const other = p("o1", "The first bean shoots are up already.", 2);
const past: PastEdition = { id: NOW - 3 * 86_400_000, at: NOW, stories: [{ headline: "Notes on a commonplace book", summary: "A short method for copying passages.", posts: [id("old1"), id("old2")], sid: "sOld" }], singles: [], sections: [{ name: "Writing", stories: [0], posts: [] }], who: {} };

async function mount(history: PastEdition[]) {
  const posts = [reply, other];
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: posts.map((x) => ({ ...x })), mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ id: NOW - 6 * 3600_000, since: NOW - 6 * 3600_000, until: NOW }),
    history: () => Promise.resolve({ editions: history, capped: false }),
    ai: { enabled: () => true, cached: async () => [], cachedSections: async () => [{ name: "Garden", ids: [], posts: [id("o1")] }, { name: "Mail", ids: [], posts: [id("r1")] }], write: async () => ({ written: [], status: "ok" }) },
    font: () => "serif", showFeed: () => Promise.resolve(), openPost: () => Promise.resolve(), openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  const root = (view as unknown as { contentEl: El }).contentEl;
  return root.all();
}
beforeEach(() => clearScrolls());

describe("the update row", () => {
  it("shows the older story's saved headline with an Update tag in its original section, and the reply only there", async () => {
    const all = await mount([past]);
    const row = all.find((e) => e.cls.has("blyg-daily-update")) as El;
    expect(row).toBeDefined();
    const texts = row.all().map((e) => e.text);
    expect(texts).toContain("Notes on a commonplace book");
    expect(texts).toContain("Update");
    expect(texts.some((t) => t.startsWith("Earlier story,") && t.includes("1 new reply"))).toBe(true);
    expect(texts).not.toContain("A short method for copying passages."); // folded: the old description line shows only when unfolded
    expect(all.filter((e) => e.text.includes("I tried this for a week.")).length).toBe(0); // folded: the reply is inside
    expect(all.some((e) => e.text === "Writing")).toBe(true); // the section it came from is on the page
  });
  it("is absent when no kept edition holds the story: the reply stays an ordinary post", async () => {
    const all = await mount([]);
    expect(all.some((e) => e.cls.has("blyg-daily-update"))).toBe(false);
    expect(all.some((e) => e.text.includes("I tried this for a week."))).toBe(true);
  });
});
