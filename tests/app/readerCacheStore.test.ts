// The reader's saved list: reading it back and saving it (src/app/readerCacheStore.ts). What the file may hold is tested in tests/reader-cache.test.ts; this covers
// where it is read from, which Studio it is for, the quiet period before a write, and what is never allowed to throw.
import { describe, expect, it } from "vitest";
import { CACHE_WRITE_DELAY_MS, createReaderCacheStore, type ReaderCacheDeps } from "../../src/app/readerCacheStore";
import { readerCacheOf } from "../../src/ui/readerCache";
import type { ReadingPost } from "../../src/studio/reading";

const ORIGIN = "https://studio.example.com/";
const PATH = "plugins/blyg/reader-cache.json";
const post = (id: string): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "Your Blyg", origin: "https://your-blyg.example.com/", remoteId: id, kind: "fragment", withdrawn: false, version: 1, observedAt: "2026-12-05T10:00:00Z", contentHtml: "<p>Hello</p>" } as ReadingPost);

function rig(over: Partial<ReaderCacheDeps> = {}) {
  const disk = new Map<string, string>();
  const r = { disk, writes: [] as string[], removes: [] as string[], warns: [] as string[], timers: [] as Array<{ id: number; fn: () => void; ms: number; live: boolean }>, now: Date.parse("2026-12-05T12:00:00Z"), origin: ORIGIN as string | null, deps: undefined as unknown as ReaderCacheDeps };
  r.deps = {
    files: {
      exists: async (p) => disk.has(p),
      read: async (p) => disk.get(p) ?? "",
      write: async (p, t) => void (r.writes.push(p), disk.set(p, t)),
      remove: async (p) => { if (!disk.delete(p)) throw new Error("no such file"); r.removes.push(p); },
    },
    path: () => PATH,
    origin: () => r.origin,
    now: () => r.now,
    setTimer: (fn, ms) => { const t = { id: r.timers.length + 1, fn, ms, live: true }; r.timers.push(t); return t.id; },
    clearTimer: (id) => { const t = r.timers.find((x) => x.id === id); if (t) t.live = false; },
    warn: (l) => void r.warns.push(l),
    ...over,
  };
  return r;
}
const fire = (r: ReturnType<typeof rig>): void => { for (const t of r.timers) if (t.live) { t.live = false; t.fn(); } };

describe("writing the saved list", () => {
  it("waits a moment, then writes once, to the plugin's own file", async () => {
    const r = rig();
    createReaderCacheStore(r.deps).write({ posts: [post("a")], mentions: [] });
    expect(r.writes).toEqual([]);
    expect(r.timers.map((t) => t.ms)).toEqual([CACHE_WRITE_DELAY_MS]);
    fire(r);
    await Promise.resolve();
    expect(r.writes).toEqual([PATH]);
    expect(JSON.parse(r.disk.get(PATH) ?? "{}")).toMatchObject({ v: 1, origin: ORIGIN, savedAt: r.now });
  });
  it("a newer list replaces one that has not been written yet", async () => {
    const r = rig();
    const store = createReaderCacheStore(r.deps);
    store.write({ posts: [post("old")], mentions: [] });
    store.write({ posts: [post("new")], mentions: [] });
    fire(r);
    await Promise.resolve();
    expect(r.writes).toHaveLength(1);
    expect(r.disk.get(PATH)).toContain("new");
    expect(r.disk.get(PATH)).not.toContain("old");
  });
  it("with no usable Studio at the time of writing, nothing is written", () => {
    const r = rig();
    createReaderCacheStore(r.deps).write({ posts: [post("a")], mentions: [] });
    r.origin = null;
    fire(r);
    expect(r.writes).toEqual([]);
  });
  it("a failed write is logged, not thrown", async () => {
    const r = rig({ files: { exists: async () => false, read: async () => "", remove: async () => undefined, write: async () => { throw new Error("read-only"); } } });
    createReaderCacheStore(r.deps).write({ posts: [post("a")], mentions: [] });
    fire(r);
    await new Promise((res) => setTimeout(res, 0));
    expect(r.warns).toEqual(["reader cache not written: read-only"]);
  });
});

describe("reading the saved list", () => {
  const saved = (r: ReturnType<typeof rig>, origin = ORIGIN, at = r.now - 60_000): void => void r.disk.set(PATH, JSON.stringify(readerCacheOf([post("a")], [], origin, at)));
  it("gives back a fresh list of the connected Studio", async () => {
    const r = rig();
    saved(r);
    const got = await createReaderCacheStore(r.deps).read();
    expect(got?.posts.map((p) => p.remoteId)).toEqual(["a"]);
    expect(got?.studioOrigin).toBe(ORIGIN);
  });
  it("is null when there is no file", async () => {
    expect(await createReaderCacheStore(rig().deps).read()).toBeNull();
  });
  it("is null for another Studio's list", async () => {
    const r = rig();
    saved(r, "https://other.example.com/");
    expect(await createReaderCacheStore(r.deps).read()).toBeNull();
  });
  it("is null once the list is more than two weeks old", async () => {
    const r = rig();
    saved(r, ORIGIN, r.now - 15 * 24 * 3600 * 1000);
    expect(await createReaderCacheStore(r.deps).read()).toBeNull();
  });
  it("is null, not an error, for a file that is not JSON, and when no Studio is usable", async () => {
    const r = rig();
    r.disk.set(PATH, "{not json");
    expect(await createReaderCacheStore(r.deps).read()).toBeNull();
    saved(r);
    r.origin = null;
    expect(await createReaderCacheStore(r.deps).read()).toBeNull();
  });
  it("is null when the file system itself fails", async () => {
    const r = rig({ files: { exists: async () => { throw new Error("denied"); }, read: async () => "", write: async () => undefined, remove: async () => undefined } });
    expect(await createReaderCacheStore(r.deps).read()).toBeNull();
  });
});

describe("clearing the saved list", () => {
  it("removes the file, and rejects when there is none (the command says so)", async () => {
    const r = rig();
    r.disk.set(PATH, "x");
    const store = createReaderCacheStore(r.deps);
    await store.clear();
    expect(r.removes).toEqual([PATH]);
    await expect(store.clear()).rejects.toThrow("no such file");
  });
});
