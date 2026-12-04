// Simulated end-to-end run of the quote picker's empty search (hub #324, device test of dev.24): posts are opened through the Reader's hook
// (`host.viewed`, called by ReaderView.openPost for every way a post opens: Feed card, Daily story/single, Next/Previous, quick menu, mention, quote),
// the reader's cache is written and read back as main.ts does, and the picker hooks answer an empty search.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readerCacheOf, parseReaderCache } from "../../src/ui/readerCache";
import { RecentViews, type RecentFiles } from "../../src/studio/recentStore";
import type { ReadingPost } from "../../src/studio/reading";

const ORIGIN = "https://studio.example.com";
const NOW = Date.UTC(2026, 11, 1);
const post = (id: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "sub1", subscriptionTitle: "Example blyg", origin: "https://blyg.example.com", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2026-11-01T10:00:00Z", created: null, isReply: false, contentHtml: `<p>Text of ${id}</p>`, contentMd: "", authorName: "Sam Example", authorUrl: null, sourceUrl: null, ...over,
});

function world() {
  const disk = new Map<string, string>();
  const files: RecentFiles = { exists: async (p) => disk.has(p), read: async (p) => disk.get(p) ?? "", write: async (p, t) => void disk.set(p, t) };
  const make = () => new RecentViews(files, () => "recent-views.json", () => ORIGIN, () => undefined);
  /** What main.ts does: the cache is written after a refresh, read back through the parser on every picker open. */
  const cacheOf = (posts: ReadingPost[]) => { disk.set("cache.json", JSON.stringify(readerCacheOf(posts, [], ORIGIN, NOW))); };
  const readCache = async () => parseReaderCache(JSON.parse(disk.get("cache.json") ?? "null") as unknown, ORIGIN, NOW)?.posts ?? [];
  const empty = async (recent: RecentViews) => (await recent.pickerHooks([], undefined, readCache).emptyPicks()).map((p) => p.id);
  return { disk, make, cacheOf, empty };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("quote picker after reading (simulated)", () => {
  it("lists the posts opened last first, Feed and Daily alike, and sees a new view without a restart", async () => {
    const w = world();
    const feed = ["a", "b", "c", "d", "e"].map((id, i) => post(id, { observedAt: `2026-11-0${i + 1}T00:00:00Z` }));
    w.cacheOf(feed);
    const recent = w.make();
    await recent.viewed(feed[0]!); // Feed card
    await recent.viewed(feed[1]!); // Daily story member
    expect((await w.empty(recent)).slice(0, 2)).toEqual(["b", "a"]);
    await recent.viewed(feed[0]!); // Next/Previous back to the first
    expect((await w.empty(recent)).slice(0, 2)).toEqual(["a", "b"]);
  });
  it("a post the cache does not hold yet (fetched after its last write) is still listed first, from the session's memory", async () => {
    const w = world();
    w.cacheOf([post("old1"), post("old2")]);
    const recent = w.make();
    await recent.viewed(post("fresh", { observedAt: "2026-11-30T00:00:00Z" }));
    expect((await w.empty(recent))[0]).toBe("fresh");
  });
  it("one of your own posts (subscription \"\") survives the cache's round trip and is listed", async () => {
    const w = world();
    const mine = post("mine", { subscriptionId: "", subscriptionTitle: "Your blyg", origin: null, own: true });
    w.cacheOf([mine, post("a"), post("b", { observedAt: "2026-11-05T00:00:00Z" })]);
    const recent = w.make();
    await recent.viewed(mine);
    expect((await w.empty(recent))[0]).toBe("mine");
  });
  it("after a restart the history comes back from its file once the moment of writing has passed", async () => {
    const w = world();
    const feed = [post("a"), post("b", { observedAt: "2026-11-05T00:00:00Z" })];
    w.cacheOf(feed);
    const first = w.make();
    await first.viewed(feed[0]!);
    vi.advanceTimersByTime(2500);
    expect((await w.empty(w.make()))[0]).toBe("a");
  });
});
