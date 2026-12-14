import { beforeEach, describe, expect, it } from "vitest";
import { forgetSession, noteListLoaded, seedSaved, type Saved } from "../../src/ui/readerStart";
import type { ReadingPost } from "../../src/studio/reading";

const post = (id: string): ReadingPost => ({ subscriptionId: "s", subscriptionTitle: "B", origin: "https://b.example.com/", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "2030-03-10T08:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null });
const saved = (ids: string[], at: number, origin = "https://studio.example.com"): Saved => ({ posts: ids.map(post), mentions: [], savedAt: at, studioOrigin: origin });

beforeEach(() => forgetSession());

describe("the Daily starts from the same list as the Feed (#447)", () => {
  it("takes the file's list when the session holds none, and the session then holds it", () => {
    const file = saved(["a"], 100);
    expect(seedSaved(file)).toBe(file);
  });
  it("takes the session's list when it is as new as the file: the Feed just read more than the file keeps", () => {
    noteListLoaded(saved(["a", "b", "c"], 200));
    const got = seedSaved(saved(["a"], 150));
    expect(got?.posts.map((p) => p.remoteId)).toEqual(["a", "b", "c"]);
  });
  it("takes the file's list when it is newer than the session's (another device or a later write)", () => {
    noteListLoaded(saved(["a"], 100));
    expect(seedSaved(saved(["a", "z"], 300))?.posts).toHaveLength(2);
  });
  it("never takes the list of another Studio in its place", () => {
    noteListLoaded(saved(["a", "b"], 200, "https://old.example.com"));
    expect(seedSaved(saved(["z"], 100, "https://studio.example.com"))?.posts.map((p) => p.remoteId)).toEqual(["z"]);
  });
  it("with no file at all, the session's list is what the Daily has", () => {
    noteListLoaded(saved(["a", "b"], 200));
    expect(seedSaved(null)?.posts).toHaveLength(2);
    forgetSession();
    expect(seedSaved(null)).toBeNull();
  });
});
