// The reader's one cache (app/readerStore.ts, reader sync phase 3): one file per device and connection, rows merged and never replaced, atomic writes, the two older files
// read once and left alone, and nothing written under another Studio. Fake files, clock and timers; invented rows.
import { describe, expect, it } from "vitest";
import { KEEP_NEWEST, STORE_WRITE_DELAY_MS, connectionKey, createReaderStore, pruneRows, type ReaderStoreDeps } from "../../src/app/readerStore";
import { PostPool } from "../../src/digest/editionPosts";
import { readerCacheOf } from "../../src/ui/readerCache";
import type { ReadingPost } from "../../src/studio/reading";

const NOW = Date.parse("2030-03-10T12:00:00Z");
const O1 = "https://studio.example.com/";
const O2 = "https://other.example.com/";
const DIR = "plugins/blyg";
const post = (i: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(i).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - i * 60_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>post ${i}</p>`, contentMd: "secret markdown", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const range = (from: number, n: number): ReadingPost[] => Array.from({ length: n }, (_, k) => post(from + k));

function rig(over: Partial<ReaderStoreDeps> = {}, device = "devAaaa") {
  const disk = new Map<string, string>();
  const r = { disk, origin: O1 as string | null, now: NOW, ops: [] as string[], timers: [] as Array<{ fn: () => void; live: boolean; ms: number }>, deps: undefined as unknown as ReaderStoreDeps };
  r.deps = {
    files: {
      exists: async (p) => disk.has(p), read: async (p) => disk.get(p) ?? "", write: async (p, t) => void (r.ops.push(`write ${p}`), disk.set(p, t)), remove: async (p) => void (r.ops.push(`remove ${p}`), disk.delete(p)),
      rename: async (a, b) => { r.ops.push(`rename ${a}`); const t = disk.get(a); if (t === undefined) throw new Error("missing"); disk.set(b, t); disk.delete(a); },
      mkdir: async () => undefined, list: async (d) => [...disk.keys()].filter((p) => p.startsWith(`${d}/`)),
    },
    dir: () => DIR, device: () => device, origin: () => r.origin, now: () => r.now,
    setTimer: (fn, ms) => (r.timers.push({ fn, live: true, ms }), r.timers.length), clearTimer: (id) => void (r.timers[id - 1]!.live = false), warn: () => undefined, ...over,
  };
  const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const fire = async (): Promise<void> => { await settle(); for (const t of r.timers) if (t.live) { t.live = false; t.fn(); } await settle(); };
  const file = (origin = O1): { posts: ReadingPost[]; coverage: unknown; origin: string } | null => { const t = disk.get(`${DIR}/reader/${connectionKey(origin)}.${device}.json`); return t ? (JSON.parse(t) as never) : null; };
  return { r, fire, file };
}

describe("one file per device and connection", () => {
  it("writes once, a moment after the last change, atomically (a temporary file, then a rename), without Markdown", async () => {
    const { r, fire, file } = rig();
    const store = createReaderStore(r.deps);
    store.write({ posts: range(0, 5), mentions: [] });
    store.write({ posts: range(0, 8), mentions: [] });
    await Promise.resolve();
    await fire();
    expect(r.timers.filter((t) => t.live || true).every((t) => t.ms === STORE_WRITE_DELAY_MS)).toBe(true);
    expect(r.ops.filter((o) => o.startsWith("write")).length).toBe(1);
    expect(r.ops.some((o) => o.startsWith("rename") && o.endsWith(".tmp"))).toBe(true);
    expect(file()?.posts).toHaveLength(8);
    expect(JSON.stringify(file())).not.toContain("secret markdown");
    expect([...r.disk.keys()].some((k) => k.endsWith(".tmp"))).toBe(false);
  });
  it("the name carries the connection key and the device, never a token; another Studio has its own file", async () => {
    const { r, fire, file } = rig();
    const store = createReaderStore(r.deps);
    store.write({ posts: range(0, 2), mentions: [] });
    await fire();
    r.origin = O2;
    expect(await store.read()).toBeNull(); // nothing of the first connection is shown under the second
    store.write({ posts: range(10, 1), mentions: [] });
    await fire();
    expect(file(O1)?.posts).toHaveLength(2);
    expect(file(O2)?.posts).toHaveLength(1);
    expect([...r.disk.keys()].every((k) => /reader\/[0-9a-z]+\.devAaaa\.json$/.test(k))).toBe(true);
  });
  it("a write waiting when the connection is switched is not written under the new one", async () => {
    const { r, fire, file } = rig();
    const store = createReaderStore(r.deps);
    store.write({ posts: range(0, 2), mentions: [] });
    await Promise.resolve();
    await Promise.resolve();
    r.origin = O2;
    await fire();
    expect(file(O1)).toBeNull();
    expect(file(O2)).toBeNull();
  });
});

describe("rows are merged, never replaced", () => {
  it("a read that brings fewer rows leaves the rest; a version never goes down; a withdrawal replaces", async () => {
    const { r, fire } = rig();
    const store = createReaderStore(r.deps);
    store.write({ posts: [...range(0, 10), post(3, { version: 2, withdrawn: true })].filter((p, i, a) => a.findIndex((q) => q.remoteId === p.remoteId && q.version > p.version) < 0), mentions: [] });
    await fire();
    store.write({ posts: [post(3, { version: 1 }), post(0)], mentions: [] }); // a stale, shorter read
    await fire();
    const got = await store.read();
    expect(got?.posts).toHaveLength(10);
    expect(got?.posts.find((p) => p.remoteId === post(3).remoteId)).toMatchObject({ version: 2, withdrawn: true });
  });
  it("keeps the newest rows however old, the young ones, and at most 1200", () => {
    const old = (i: number) => post(i, { observedAt: new Date(NOW - 60 * 24 * 3600_000 - i * 60_000).toISOString() });
    const rows = [...range(0, 10), ...Array.from({ length: 600 }, (_, i) => old(i + 100))];
    const kept = pruneRows(rows, NOW);
    expect(kept.length).toBe(KEEP_NEWEST); // ten young rows are inside the newest 400; the rest of the old ones are not kept
    expect(pruneRows(range(0, 3000), NOW).length).toBeLessThanOrEqual(1200);
  });
});

describe("the older files", () => {
  const legacy = (posts: ReadingPost[], at = NOW - 1000) => JSON.stringify(readerCacheOf(posts, [], O1, at));
  it("are read once into the new file and left where they are", async () => {
    const { r, fire, file } = rig();
    r.disk.set(`${DIR}/reader-cache.json`, legacy(range(0, 4)));
    r.disk.set(`${DIR}/digest-posts-devAaaa.json`, JSON.stringify({ v: 1, coverage: { since: 1, at: 2, complete: true, ended: false, capped: false, interrupted: false, oldest: 3 }, posts: range(50, 2) }));
    const store = createReaderStore(r.deps);
    expect((await store.read())?.posts).toHaveLength(6);
    await fire();
    expect(file()?.posts).toHaveLength(6);
    expect(file()?.coverage).toMatchObject({ complete: true });
    expect(r.disk.has(`${DIR}/reader-cache.json`)).toBe(true);
    expect(r.disk.has(`${DIR}/digest-posts-devAaaa.json`)).toBe(true);
  });
  it("a list of another Studio is not taken, and neither is a pool beside it", async () => {
    const { r } = rig();
    r.disk.set(`${DIR}/reader-cache.json`, JSON.stringify(readerCacheOf(range(0, 4), [], O2, NOW - 1000)));
    r.disk.set(`${DIR}/digest-posts-devAaaa.json`, JSON.stringify({ v: 1, coverage: null, posts: range(50, 2) }));
    expect(await createReaderStore(r.deps).read()).toBeNull();
  });
  it("an older file newer than the store (written by a build before this one) is read in again at the next start", async () => {
    const { r, fire } = rig();
    const a = createReaderStore(r.deps);
    a.write({ posts: range(0, 3), mentions: [] });
    await fire();
    r.now += 60_000;
    r.disk.set(`${DIR}/reader-cache.json`, legacy(range(100, 2), r.now));
    const b = createReaderStore(r.deps); // a new session
    expect((await b.read())?.posts).toHaveLength(5);
  });
  it("clearing removes the store and the older files, and cancels a write that was waiting", async () => {
    const { r, fire } = rig();
    r.disk.set(`${DIR}/reader-cache.json`, legacy(range(0, 4)));
    const store = createReaderStore(r.deps);
    await store.read();
    store.write({ posts: range(0, 6), mentions: [] });
    await Promise.resolve();
    await store.clear();
    await fire();
    expect([...r.disk.keys()]).toEqual([]);
    await expect(store.clear()).rejects.toThrow();
  });
});

describe("the Daily's pool over the same rows", () => {
  it("the pool keeps coverage and rows in the same file, and a rejected disk write is tried again", async () => {
    let failOnce = true;
    const { r, fire, file } = rig();
    r.deps.files.write = async (p, t) => { if (failOnce) { failOnce = false; throw new Error("disk full"); } r.disk.set(p, t); };
    const store = createReaderStore(r.deps);
    store.write({ posts: range(0, 4), mentions: [] });
    const pool = new PostPool(store.pool, () => NOW);
    await pool.setCoverage({ since: NOW - 1000, at: NOW, complete: true, ended: false, capped: false, interrupted: false, oldest: NOW - 5000 });
    await fire();
    expect(file()).toBeNull(); // the first write failed; the rows stay unsaved and go out with the next change
    store.write({ posts: range(0, 4), mentions: [] });
    await fire();
    expect(file()?.coverage).toMatchObject({ complete: true });
    expect(file()?.posts).toHaveLength(4);
    expect((await store.read())?.posts).toHaveLength(4);
  });
  it("reports rows, size, oldest day and files of other devices", async () => {
    const { r, fire } = rig();
    r.disk.set(`${DIR}/reader/${connectionKey(O1)}.devZzzz.json`, "{}");
    const store = createReaderStore(r.deps);
    store.write({ posts: range(0, 4), mentions: [] });
    await fire();
    expect(await store.facts()).toMatchObject({ rows: 4, foreign: 1, oldestDay: "2030-03-10", migrated: false });
  });
});
