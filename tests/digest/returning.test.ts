// #404: replies to a story of an earlier edition come back as one update per story, by reply link only.
import { describe, expect, it } from "vitest";
import { buildPast, parseHistory, type PastEdition } from "../../src/digest/history";
import { returningStories } from "../../src/digest/returning";
import type { ReadingPost } from "../../src/studio/reading";

const p = (over: Partial<ReadingPost>): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "S", origin: "https://a.example/", remoteId: "x", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "2026-12-16T08:00:00Z", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });
const reply = (id: string, to: string): ReadingPost => p({ remoteId: id, isReply: true, stubTarget: { origin: "https://a.example/", id: to } });
const ed = (id: number, over: Partial<PastEdition> = {}): PastEdition => ({ id, at: id, stories: [{ headline: "Commonplace books", summary: "A method.", posts: ["a1", "a2"], sid: "sAAA" }], singles: [], sections: [{ name: "Writing", stories: [0], posts: [] }], who: {}, ...over });
const today = 1000;

describe("returningStories", () => {
  it("returns the older story with its saved headline, summary and section", () => {
    const r = returningStories([reply("n1", "a2")], [ed(500)], today, new Set(["n1"]));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ sid: "sAAA", edition: 500, headline: "Commonplace books", summary: "A method.", section: "Writing" });
    expect(r[0]?.replies.map((x) => x.remoteId)).toEqual(["n1"]);
  });
  it("joins several replies to one story and uses the newest edition that holds it", () => {
    const r = returningStories([reply("n1", "a1"), reply("n2", "a2")], [ed(400), ed(500, { stories: [{ headline: "Newer title", summary: "", posts: ["a1", "a2", "a3"], sid: "sAAA" }] })], today, new Set());
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ edition: 500, headline: "Newer title" });
    expect(r[0]?.replies).toHaveLength(2);
  });
  it("ignores posts that are not replies, replies to unknown posts, a parent in today's edition, and editions from today on", () => {
    expect(returningStories([p({ remoteId: "n1" }), reply("n2", "zzz"), reply("n3", "a1")], [ed(500)], today, new Set(["a1"]))).toEqual([]);
    expect(returningStories([reply("n1", "a1")], [ed(1000), ed(1200)], today, new Set())).toEqual([]);
  });
  it("gives an old record without an id the id of the story's first post, and a story with no saved headline stays an ordinary post", () => {
    const { sid: _sid, ...bare } = (ed(500).stories[0] as NonNullable<PastEdition["stories"][0]>);
    void _sid;
    expect(returningStories([reply("n1", "a1")], [ed(500, { stories: [bare] })], today, new Set())[0]?.sid).toMatch(/^s[0-9a-z]+$/);
    expect(returningStories([reply("n1", "a1")], [ed(500, { stories: [{ ...bare, headline: "" }] })], today, new Set())).toEqual([]);
  });
  it("keeps the story id in the saved history and reads old records without one", () => {
    const rec = buildPast(7, [{ id: "sBBB", headline: "H", terms: [], posts: [p({ remoteId: "a1" }), p({ remoteId: "a2" })], newest: 1 }], { written: [], sections: null }, [], 9);
    expect(rec.stories[0]?.sid).toBe("sBBB");
    expect(parseHistory({ editions: [rec] }).editions[0]?.stories[0]?.sid).toBe("sBBB");
    expect(parseHistory({ editions: [{ ...rec, stories: [{ headline: "H", summary: "", posts: ["a1"] }] }] }).editions[0]?.stories[0]?.sid).toBeUndefined();
  });
});
