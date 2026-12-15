// Reader sync phase 0 (hub decision READER-SYNC-DECISION-2026-12-15, issue #491): the reader's refresh and cache failures found on 2026-12-15, as permanent tests.
// Fixtures are invented. Every case that fails today is `it.fails` and names the phase that fixes it (never skipped): when a phase turns one green, vitest says so
// and the marker is changed to `it`. The edition delivery matrix is in tests/digest/sync-matrix.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { createDigestRefresh, type ListSnapshot } from "../src/app/readerRefresh";
import { createReaderCacheStore, type ReaderCacheDeps } from "../src/app/readerCacheStore";
import { noteDigestRead } from "../src/app/sessionList";
import { PostPool } from "../src/digest/editionPosts";
import { forgetSession, heldList, noteListLoaded } from "../src/ui/readerStart";
import { keepOlderTail } from "../src/ui/readerSync";
import type { ReadingPost } from "../src/studio/reading";
import type { ReaderData } from "../src/ui/ReaderView";

const T = Date.parse("2030-03-10T12:00:00Z");
const ORIGIN = "https://studio.example.com/";
const post = (i: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(i).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(T - i * 60_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>post ${i}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const range = (from: number, n: number): ReadingPost[] => Array.from({ length: n }, (_, k) => post(from + k));
const data = (posts: ReadingPost[], over: Partial<ReaderData> = {}): ReaderData => ({ posts, mentions: [], note: "", studioOrigin: ORIGIN, fromCache: false, mentionsFetched: true, ...over });
const ids = (l: ReadingPost[]): string[] => l.map((p) => p.remoteId);

beforeEach(() => forgetSession());

describe("a partial read must not shrink what is known [phase 1, #492]", () => {
  // A fill that was cut off after 100 rows returns those 100 as "the list": the 300 posts held (and later written to the startup file) are replaced.
  it.fails("a walk cut off after 100 rows leaves the 300 held posts in the list", async () => {
    const held: ListSnapshot = { posts: range(0, 300), mentions: [] };
    const reader = {
      checkForNew: () => Promise.resolve({ asked: false as const }),
      changeMarks: () => Promise.resolve(null),
      load: () => Promise.reject(new Error("a fill reads by `fill`")),
      writeCache: () => undefined,
      fill: () => Promise.resolve({ ok: true as const, data: data(range(0, 100)), fill: { oldest: T - 99 * 60_000, ended: false, reached: false, capped: false, interrupted: true } }),
    };
    const refresh = createDigestRefresh(reader, () => T, undefined, undefined, () => Promise.resolve({ since: T - 29 * 3600_000, coverage: null, retainedOnly: 0 }));
    const got = await refresh({ held, alive: () => true, status: () => undefined });
    if (!got.ok) throw new Error("refresh failed");
    expect(got.list.posts.length).toBeGreaterThanOrEqual(300);
  });
});

describe("the saved list file belongs to one connection [phase 1, #492]", () => {
  function rig() {
    const disk = new Map<string, string>();
    const r = { disk, origin: ORIGIN as string | null, timers: [] as Array<{ fn: () => void; live: boolean }>, deps: undefined as unknown as ReaderCacheDeps };
    r.deps = {
      files: { exists: async (p) => disk.has(p), read: async (p) => disk.get(p) ?? "", write: async (p, t) => void disk.set(p, t), remove: async (p) => void disk.delete(p) },
      path: () => "plugin/reader-cache.json", origin: () => r.origin, now: () => T,
      setTimer: (fn) => (r.timers.push({ fn, live: true }), r.timers.length), clearTimer: (id) => void (r.timers[id - 1]!.live = false), warn: () => undefined,
    };
    const fire = async (): Promise<void> => { for (const t of r.timers) if (t.live) { t.live = false; t.fn(); } await Promise.resolve(); };
    return { r, fire };
  }
  it.fails("a delayed write is cancelled when the file is cleared (the file does not come back)", async () => {
    const { r, fire } = rig();
    const store = createReaderCacheStore(r.deps);
    store.write({ posts: [post(1)], mentions: [] });
    await store.clear().catch(() => undefined);
    await fire();
    expect(r.disk.has("plugin/reader-cache.json")).toBe(false);
  });
  it.fails("a delayed write of one connection's rows is never written under the next connection's origin", async () => {
    const { r, fire } = rig();
    createReaderCacheStore(r.deps).write({ posts: [post(1)], mentions: [] });
    r.origin = "https://other.example.com/"; // the connection was switched before the timer ran
    await fire();
    const written = r.disk.get("plugin/reader-cache.json");
    expect(written === undefined || !written.includes("post 1")).toBe(true);
  });
  it("control: with no timer pending, a write after the switch is for the new origin", async () => {
    const { r, fire } = rig();
    r.origin = "https://other.example.com/";
    createReaderCacheStore(r.deps).write({ posts: [post(2)], mentions: [] });
    await fire();
    expect(JSON.parse(r.disk.get("plugin/reader-cache.json") ?? "{}")).toMatchObject({ origin: "https://other.example.com/" });
  });
});

describe("the session list is per connection [phase 1, #492]", () => {
  it.fails("a Digest read from another Studio does not relabel the rows held from the first one", () => {
    noteListLoaded({ posts: range(0, 5), mentions: [], savedAt: T - 1000, studioOrigin: "https://first.example.com/" });
    noteDigestRead({ posts: range(100, 3), mentions: [], savedAt: T, studioOrigin: "https://second.example.com/" });
    const l = heldList();
    expect(l?.studioOrigin).toBe("https://second.example.com/");
    expect(ids(l?.posts ?? [])).toEqual(ids(range(100, 3))); // zero rows of the first connection
  });
});

describe("a failed pool write is retried [phase 1, #492]", () => {
  it.fails("a rejected write is attempted again on the next identical retain", async () => {
    let fail = true;
    const writes: string[] = [];
    const pool = new PostPool({ read: async () => null, write: async (t) => { if (fail) { fail = false; throw new Error("disk full"); } writes.push(t); } }, () => T);
    const list = range(0, 5);
    await pool.retain(list);
    await pool.retain(list); // identical input: today the snapshot counts as persisted after the failed attempt
    expect(writes.length).toBe(1);
  });
});

describe("rows that tie at the page boundary are kept [phase 1, #492]", () => {
  it.fails("a held post at the same instant as the fresh list's oldest row stays when more older posts exist", () => {
    const fresh = range(0, 200);
    const oldest = Date.parse(fresh[199]!.observedAt);
    const tied = post(900, { observedAt: new Date(oldest).toISOString() }); // a distinct post at the identical instant
    const out = keepOlderTail([...fresh, tied], fresh, true);
    expect(ids(out)).toContain(tied.remoteId);
  });
  it("control: a held post older than everything fresh stays", () => {
    const fresh = range(0, 200);
    const older = post(900);
    expect(ids(keepOlderTail([...fresh, older], fresh, true))).toContain(older.remoteId);
  });
});

describe("a late response does not overwrite a newer one [phase 1, #492]", () => {
  it.fails("a Refresh that was replaced while its list was being read does not publish that list", async () => {
    let release!: (d: ReaderData) => void;
    const slow = new Promise<ReaderData>((res) => (release = res));
    let alive = true;
    const published: number[] = [];
    const reader = {
      checkForNew: () => Promise.resolve({ asked: false as const }),
      changeMarks: () => Promise.resolve(null),
      load: () => ((alive = false), slow.then((d) => ({ ok: true as const, data: d }))), // the page is replaced while the read is out
      writeCache: () => undefined,
    };
    const refresh = createDigestRefresh(reader, () => T, (l) => void published.push(l.posts.length));
    const first = refresh({ held: null, alive: () => alive, status: () => undefined });
    await new Promise((r) => setTimeout(r, 0));
    release(data(range(0, 3)));
    await first;
    expect(published).toEqual([]);
  });
});

describe("a service note survives a skipped poll [phase 1, #492, #446]", () => {
  it.fails("the note of a read that could not get the mentions reaches the Refresh result next to the skip reason", async () => {
    const reader = {
      checkForNew: () => Promise.resolve({ asked: false as const, reason: "Asked a moment ago, using what the Studio has." }),
      changeMarks: () => Promise.resolve(null),
      load: () => Promise.resolve({ ok: true as const, data: data(range(0, 3), { note: "Mentions could not be read.", mentionsFetched: false }) }),
      writeCache: () => undefined,
    };
    const got = await createDigestRefresh(reader, () => T)({ held: { posts: range(0, 3), mentions: [] }, alive: () => true, status: () => undefined });
    if (!got.ok) throw new Error("refresh failed");
    expect(got.note ?? "").toContain("Mentions could not be read.");
  });
});
