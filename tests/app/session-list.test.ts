import { beforeEach, describe, expect, it } from "vitest";
import { createDigestRefresh } from "../../src/app/readerRefresh";
import { noteDigestRead } from "../../src/app/sessionList";
import { forgetSession, heldList, noteListLoaded } from "../../src/ui/readerStart";
import type { ReadingPost } from "../../src/studio/reading";
import type { ReaderData } from "../../src/ui/ReaderView";

// 2/3 follow-ups, item 3 (F-B): the Digest's first fill reads the list only down to the edition's window. It must not shorten the list the Feed shares with it for the session:
// "Load older" posts beyond the window's start stay. Fixtures are invented.
const T = Date.parse("2030-03-10T12:00:00Z");
const post = (i: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(i).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(T - i * 60_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const range = (from: number, n: number): ReadingPost[] => Array.from({ length: n }, (_, k) => post(from + k));

beforeEach(() => forgetSession());

describe("the Feed's list survives a Digest Refresh with a fill", () => {
  it("the Feed holds 600 posts; a Digest Refresh that reads 120 down to the window's start; the session list still holds 600, with the fresh rows winning", async () => {
    noteListLoaded({ posts: range(0, 600), mentions: [], savedAt: T - 3600_000, studioOrigin: "https://studio.example.com" });
    const data = (posts: ReadingPost[]): ReaderData => ({ posts, mentions: [], note: "", studioOrigin: "https://studio.example.com", fromCache: false, mentionsFetched: false } as ReaderData);
    const filledPosts = [post(0, { version: 2, readVersion: 2 }), ...range(1, 119)];
    const reader = {
      checkForNew: () => Promise.resolve({ asked: false as const }),
      changeMarks: () => Promise.resolve(null),
      load: () => Promise.reject(new Error("a fill reads by `fill`")),
      writeCache: () => undefined,
      fill: () => Promise.resolve({ ok: true as const, data: data(filledPosts), fill: { oldest: T - 119 * 60_000, ended: false, reached: true, capped: false, interrupted: false } }),
    };
    const refresh = createDigestRefresh(reader, () => T, (l, origin, at) => noteDigestRead({ posts: l.posts, mentions: l.mentions, savedAt: at, studioOrigin: origin }), undefined, () => Promise.resolve({ since: T - 29 * 3600_000, coverage: null, retainedOnly: 0 }));
    const got = await refresh({ held: { posts: range(0, 200), mentions: [] }, alive: () => true, status: () => undefined });
    expect(got.ok && got.coverage?.complete).toBe(true); // it was a fill
    expect(got.ok && got.list.posts.length).toBe(120); // the Digest's own list is what it read
    const session = heldList();
    expect(session?.posts).toHaveLength(600);
    expect(session?.posts.find((p) => p.remoteId === post(0).remoteId)).toMatchObject({ version: 2, readVersion: 2 }); // the row the Studio just sent replaced the older one
    expect(session?.posts[0]?.remoteId).toBe(post(0).remoteId); // newest first
  });
  it("with nothing held by the session the list is the one read", () => {
    noteDigestRead({ posts: range(0, 50), mentions: [], savedAt: T, studioOrigin: "o" });
    expect(heldList()?.posts).toHaveLength(50);
  });
});
