// #364: the v2 Story rules, as a view over clusters the edition already holds.
import { describe, expect, it } from "vitest";
import type { Cluster } from "../../src/digest/cluster";
import { applyStoryRules, earned, explicitGroups } from "../../src/digest/storyRules";
import type { ReadingPost } from "../../src/studio/reading";

const post = (id: string, blyg: string, over: Partial<ReadingPost> = {}): ReadingPost =>
  ({ subscriptionId: blyg, subscriptionTitle: blyg, origin: `https://${blyg}.example`, remoteId: id, kind: "fragment", withdrawn: false, version: 1, contentHtml: `<p>post ${id}</p>`, observedAt: "2026-12-05T10:00:00Z", ...over } as ReadingPost);
const reply = (id: string, blyg: string, to: string, over: Partial<ReadingPost> = {}): ReadingPost => post(id, blyg, { stubTarget: { origin: "https://x.example", id: to }, ...over });
const cluster = (posts: ReadingPost[], over: Partial<Cluster> = {}): Cluster => ({ posts, newest: 1, headline: "h", terms: [], ...over });

describe("which explicit groups earn Story status (v2)", () => {
  it("a conversation of three connected posts by two authors", () => expect(earned([post("a", "ann"), reply("b", "ben", "a"), reply("c", "ann", "b")])).toBe("conversation"));
  it("two connected posts alone do not qualify", () => expect(earned([post("a", "ann"), reply("b", "ben", "a")])).toBeNull());
  it("two distinct authors answering one target outside the edition qualify", () => expect(earned([reply("b", "ben", "old"), reply("c", "cy", "old")])).toBe("shared target"));
  it("one author's reply chain of three qualifies", () => expect(earned([post("a", "ann"), reply("b", "ann", "a"), reply("c", "ann", "b")])).toBe("own chain"));
  it("one author quoting a common outside target three times is not a chain", () => expect(earned([reply("a", "ann", "old"), reply("b", "ann", "old"), reply("c", "ann", "old")])).toBeNull());
  it("two similar posts of one author with no link are not even a group", () => expect(explicitGroups([post("a", "ann"), post("b", "ann")]).map((g) => g.length)).toEqual([1, 1]));
});

describe("the edition seen under v2", () => {
  const convo = cluster([post("a", "ann"), reply("b", "ben", "a"), reply("c", "ann", "b")], { id: "story1", hasText: true });
  const similar = cluster([post("x", "ann"), post("y", "ann")], { id: "story2" });
  it("v1 is the edition as it is", () => {
    const r = applyStoryRules("v1", [similar, convo], []);
    expect(r.clusters).toEqual([similar, convo]);
  });
  it("v2 keeps an earned Story whole, with its id and saved text, and sends a similarity-only pair to single posts", () => {
    const r = applyStoryRules("v2", [similar, convo], []);
    expect(r.clusters).toEqual([convo]);
    expect(r.mixed.map((p) => p.remoteId).sort()).toEqual(["x", "y"]);
  });
  it("every post stays accounted for", () => {
    const lone = post("z", "dan");
    const r = applyStoryRules("v2", [similar, convo], [lone]);
    const ids = [...r.clusters.flatMap((c) => c.posts), ...r.mixed].map((p) => p.remoteId).sort();
    expect(ids).toEqual(["a", "b", "c", "x", "y", "z"]);
  });
  it("a cluster joined partly by similarity keeps only its explicit part, as a new group without the old id", () => {
    const joined = cluster([post("a", "ann"), reply("b", "ben", "a"), reply("c", "ann", "b"), post("s", "dan")], { id: "story3", hasText: true });
    const r = applyStoryRules("v2", [joined], []);
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0]?.posts.map((p) => p.remoteId)).toEqual(["a", "b", "c"]);
    expect(r.clusters[0]?.id).toBeUndefined();
    expect(r.mixed.map((p) => p.remoteId)).toEqual(["s"]);
  });
  it("ranks by distinct authors, then connected posts", () => {
    const two = cluster([post("a", "ann"), reply("b", "ben", "a"), reply("c", "ann", "b"), reply("d", "ben", "c")]);
    const three = cluster([post("p", "ann"), reply("q", "ben", "p"), reply("r", "cy", "q")]);
    const r = applyStoryRules("v2", [two, three], []);
    expect(r.clusters.map((c) => c.posts.length)).toEqual([3, 4]);
  });
  it("v2 does not change what it was given", () => {
    const input = [similar, convo];
    const before = JSON.stringify(input);
    applyStoryRules("v2", input, []);
    expect(JSON.stringify(input)).toBe(before);
  });
});
