import { describe, expect, it, beforeEach } from "vitest";
import { applySourceFilter, clearHiddenSources, hiddenSources, setHiddenSources, sourcesOf } from "../../src/digest/sourceFilter";
import type { DailyModel } from "../../src/digest/daily";
import type { Cluster } from "../../src/digest/cluster";
import type { ReadingPost } from "../../src/studio/reading";

const p = (id: string, sub: string): ReadingPost => ({ subscriptionId: sub, subscriptionTitle: `Blyg ${sub}`, origin: `https://${sub}.example/`, remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "2030-03-10T08:00:00Z", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null });
const cl = (id: string, posts: ReadingPost[]): Cluster => (({ id, headline: id, posts, terms: [], newest: 1 }));
const model = (): DailyModel => ({ since: 0, until: 1, postCount: 7, front: [cl("a", [p("1", "x"), p("2", "x")]), cl("b", [p("3", "x"), p("4", "y")])], moreClusters: 0, rest: [], kept: [], mixed: [p("5", "x"), p("6", "y"), p("7", "y")], letters: [], corrections: [], retractions: [] });
beforeEach(() => clearHiddenSources());

describe("the Daily's source filter (#195)", () => {
  it("counts the posts of each source, the busiest first", () => {
    expect(sourcesOf(model()).map((s) => [s.key, s.count])).toEqual([["x", 4], ["y", 3]]);
  });
  it("hides single posts and stories made only of the hidden source, and keeps a mixed story whole", () => {
    const f = applySourceFilter(model(), new Set(["x"]));
    expect(f.model.front.map((c) => c.id)).toEqual(["b"]);
    expect(f.model.front[0]?.posts).toHaveLength(2);
    expect(f.model.mixed.map((q) => q.remoteId)).toEqual(["6", "7"]);
    expect(f.hiddenPosts).toBe(3); // the story a (2) and the single 5
    expect(f.inStories).toBe(1); // the post 3 inside story b
    expect(f.model.postCount).toBe(4);
  });
  it("is the same model when nothing is hidden and never touches the original", () => {
    const m = model();
    expect(applySourceFilter(m, new Set()).model).toBe(m);
    applySourceFilter(m, new Set(["x", "y"]));
    expect(m.mixed).toHaveLength(3);
  });
  it("is remembered per edition", () => {
    setHiddenSources(10, ["x"]);
    expect([...hiddenSources(10)]).toEqual(["x"]);
    expect(hiddenSources(11).size).toBe(0);
    setHiddenSources(10, []);
    expect(hiddenSources(10).size).toBe(0);
  });
});
