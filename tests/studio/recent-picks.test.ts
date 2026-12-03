// The Insert quote / Insert link picker after reading (#324): recently viewed posts first on an empty search, relevance then recency when typing,
// clean previews, a deterministic fallback with no history, and a bounded id-only history.
import { describe, expect, it } from "vitest";
import { cleanPreview, emptySearchPicks, MAX_RECENT, noteViewed, parseRecent, rankPicks, recentFileOf } from "../../src/studio/recentPicks";
import type { StudioPick } from "../../src/studio/picker";
import type { ReadingPost } from "../../src/studio/reading";

const post = (id: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "sub1", subscriptionTitle: "Example blyg", origin: "https://blyg.example.com", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2026-11-01T10:00:00Z", created: null, isReply: false, contentHtml: `<p>Text of ${id}</p>`, contentMd: "", authorName: "Sam Example", authorUrl: null, sourceUrl: null, ...over,
});
const pick = (id: string, title: string, over: Partial<StudioPick> = {}): StudioPick => ({ source: "studio", id, kind: "fragment", title, detail: "Example blyg · fragment", subscriptionId: "sub1", label: title, ...over });

describe("recent views", () => {
  it("keeps newest first, without repeats, bounded", () => {
    let list = noteViewed([], post("a"));
    list = noteViewed(list, post("b"));
    list = noteViewed(list, post("a"));
    expect(list.map((r) => r.r)).toEqual(["a", "b"]);
    for (let i = 0; i < 60; i++) list = noteViewed(list, post(`id${i}`));
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]?.r).toBe("id59");
  });
  it("stores ids only, for one Studio, and rebuilds what it reads back", () => {
    const file = recentFileOf(noteViewed([], post("a", { contentHtml: "<p>secret words</p>" })), "https://studio.example.com");
    expect(JSON.stringify(file)).not.toContain("secret");
    expect(parseRecent(file, "https://studio.example.com")).toEqual([{ s: "sub1", r: "a" }]);
    expect(parseRecent(file, "https://other.example.com")).toEqual([]);
    expect(parseRecent({ v: 1, origin: "x", refs: [{ s: 1 }, "no"] }, "x")).toEqual([]);
  });
});

describe("empty search", () => {
  const posts = [post("a", { observedAt: "2026-11-01T00:00:00Z" }), post("b", { observedAt: "2026-11-03T00:00:00Z" }), post("c", { observedAt: "2026-11-02T00:00:00Z" })];
  it("lists viewed posts newest-viewed first, then the vault notes, then the newest other posts", () => {
    const own = [pick("n1", "Own note", { source: "vault", subscriptionId: null })];
    const got = emptySearchPicks({ recent: [{ s: "sub1", r: "c" }, { s: "sub1", r: "a" }], posts, own, max: 10 });
    expect(got.map((p) => p.id)).toEqual(["c", "a", "n1", "b"]);
  });
  it("with no history falls back deterministically: vault notes by recency, then newest posts", () => {
    const own = [pick("n1", "Own note", { source: "vault", subscriptionId: null })];
    const got = emptySearchPicks({ recent: [], posts, own, max: 10 });
    expect(got.map((p) => p.id)).toEqual(["n1", "b", "c", "a"]);
    expect(emptySearchPicks({ recent: [], posts, own, max: 10 })).toEqual(got);
  });
  it("leaves out withdrawn posts and posts it no longer holds", () => {
    const got = emptySearchPicks({ recent: [{ s: "sub1", r: "gone" }, { s: "sub1", r: "w" }], posts: [...posts, post("w", { withdrawn: true })], own: [], max: 10 });
    expect(got.map((p) => p.id)).toEqual(["b", "c", "a"]);
  });
  it("shows a clean text preview and the source, never HTML", () => {
    const got = emptySearchPicks({ recent: [], posts: [post("a", { contentHtml: "<h2>Title</h2><p>Some <a href=\"https://x.example.com\">linked</a> words &amp; more</p>" })], own: [], max: 5 });
    expect(got[0]?.title).toBe("Title Some linked words & more");
    expect(got[0]?.detail).toContain("Sam Example");
  });
});

describe("typed search", () => {
  it("puts the best textual match first, recency only breaks ties", () => {
    const picks = [pick("1", "Notes on gardens and rain"), pick("2", "Rain"), pick("3", "A long essay that mentions rain once"), pick("4", "Rain barrels")];
    const ranked = rankPicks(picks, "rain", [{ s: "sub1", r: "4" }]);
    expect(ranked.map((p) => p.id)).toEqual(["2", "4", "1", "3"]); // exact title, title starts with it, then the two that only contain it (in their order)
  });
  it("breaks ties by recency of viewing", () => {
    const picks = [pick("1", "Alpha rain"), pick("2", "Beta rain")];
    expect(rankPicks(picks, "rain", [{ s: "sub1", r: "2" }]).map((p) => p.id)).toEqual(["2", "1"]);
  });
  it("is stable for equal scores without history", () => {
    const picks = [pick("1", "Alpha rain"), pick("2", "Beta rain")];
    expect(rankPicks(picks, "rain", []).map((p) => p.id)).toEqual(["1", "2"]);
  });
});

describe("clean previews", () => {
  it("drops Markdown syntax", () => {
    expect(cleanPreview("## A [link](https://x.example.com/a) and **bold** with [[Note|alias]] and ![[01hzy]]")).toBe("A link and bold with alias and");
    expect(cleanPreview("> - *quoted* `code`")).toBe("quoted code");
  });
});
