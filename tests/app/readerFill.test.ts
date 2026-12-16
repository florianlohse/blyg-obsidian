import { describe, expect, it } from "vitest";
import { walkDown, FILL_MAX_PAGES } from "../../src/app/readerFill";
import { readListAfter } from "../../src/app/readerRefresh";
import { PostPool, coverageOf, needsFill, type Coverage } from "../../src/digest/editionPosts";
import { buildDaily } from "../../src/digest/daily";
import { noteVersions } from "../../src/digest/versionMap";
import type { ReadingPost } from "../../src/studio/reading";
import type { StudioResult } from "../../src/studio/types";

// Increment 3c, the first fill and the freshness of retained posts. The fake Studio serves its reading list newest first in pages of 100 and counts every request.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;
const SINCE = NOW - 29 * H;
const iso = (t: number): string => new Date(t).toISOString();
const post = (i: number, observedAt: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(i).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: iso(observedAt), created: null, isReply: false, stubTarget: null, contentHtml: `<p>Words number ${i} about a subject of its own.</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});

type Listed = { posts: ReadingPost[]; complete: boolean; unreadable: number; stopped: boolean; next: string | null };
/** A Studio list in pages of `size`: the walk the real client makes (pages in order, `stopAfter` asked after each, a page cap), with a failure scripted at a page. */
function studio(rows: ReadingPost[], opts: { failAtPage?: number; failCode?: string } = {}) {
  const sorted = [...rows].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt) || (a.remoteId < b.remoteId ? 1 : -1));
  const calls = { walks: 0, pages: 0 };
  const client = {
    listReading: async (maxPages = 4, onPage?: (so: ReadingPost[]) => void, o?: { pageSize?: number; stopAfter?: (rows: ReadingPost[]) => boolean; cursor?: string }): Promise<StudioResult<Listed>> => {
      calls.walks++;
      const size = o?.pageSize ?? 100;
      const got: ReadingPost[] = [];
      const start = o?.cursor ? Number(o.cursor.replace("c", "")) : 0; // the cursor is the index of the next page
      for (let page = start; page < start + maxPages; page++) {
        calls.pages++;
        if (opts.failAtPage === page) return { kind: "error", status: 409, message: opts.failCode ?? "The list kept changing while it was being read. Try again in a moment." };
        const rowsOfPage = sorted.slice(page * size, (page + 1) * size);
        got.push(...rowsOfPage);
        onPage?.([...got]);
        if ((page + 1) * size >= sorted.length) return { kind: "ok", value: { posts: got, complete: true, unreadable: 0, stopped: false, next: null } };
        if (o?.stopAfter?.(rowsOfPage)) return { kind: "ok", value: { posts: got, complete: false, unreadable: 0, stopped: true, next: `c${page + 1}` } };
      }
      return { kind: "ok", value: { posts: got, complete: false, unreadable: 0, stopped: false, next: `c${start + maxPages}` } };
    },
  };
  return { client, calls };
}
const busy = (count: number): ReadingPost[] => Array.from({ length: count }, (_, i) => post(i + 1, NOW - (i * 29 * H) / count));

describe("walkDown: the first fill", () => {
  it("reads pages until one passes the window's start, and says it reached it", async () => {
    const s = studio([...busy(350), ...Array.from({ length: 300 }, (_, i) => post(1000 + i, SINCE - (i + 1) * 60_000))]);
    const r = await walkDown(s.client, { downTo: SINCE });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.fill).toMatchObject({ reached: true, capped: false, interrupted: false });
    expect(r.value.posts.filter((p) => Date.parse(p.observedAt) >= SINCE)).toHaveLength(350);
    expect(s.calls.walks).toBe(1);
    expect(s.calls.pages).toBe(4); // 350 in the window, the fourth page passes its start
  });
  it("4. a batch with the same observedAt spanning a page boundary: every post is held exactly once, none lost to the stop", async () => {
    const ties = Array.from({ length: 6 }, (_, i) => post(500 + i, SINCE)); // 98 newer rows, then six rows at exactly the window's start, then older ones
    const rows = [...Array.from({ length: 98 }, (_, i) => post(i + 1, NOW - i * 1000)), ...ties, ...Array.from({ length: 50 }, (_, i) => post(700 + i, SINCE - (i + 1) * 60_000))];
    const r = await walkDown(studio(rows).client, { downTo: SINCE });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const ids = r.value.posts.map((p) => p.remoteId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of ties) expect(ids).toContain(t.remoteId);
  });
  it("hitting the page cap is said, not hidden", async () => {
    const r = await walkDown(studio(busy(FILL_MAX_PAGES * 100 + 100)).client, { downTo: SINCE - 1000 * H, skimPages: 0 });
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") expect(r.value.fill).toMatchObject({ capped: true, reached: false, ended: false });
  });
  it("a backlog of old posts re-stamped with a fresh observedAt (re-versioned or re-imported) does not cap the walk: it is read past and dropped, the real window is reached", async () => {
    // The user's case: 27 blygs, a few hundred real posts in the window, but one blyg's 2500 old posts (created weeks ago) carry an observedAt of the last hours.
    const real = busy(300).map((p, i) => ({ ...p, created: p.observedAt, remoteId: `r${String(i).padStart(25, "0")}` }));
    const backlog = Array.from({ length: 2500 }, (_, i) => post(5000 + i, NOW - 60_000 - i * 1000, { created: iso(NOW - 30 * 24 * H) }));
    const older = Array.from({ length: 300 }, (_, i) => post(9000 + i, SINCE - (i + 1) * 60_000, { created: iso(SINCE - (i + 1) * 60_000) }));
    const s = studio([...real, ...backlog, ...older]);
    const r = await walkDown(s.client, { downTo: SINCE });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.fill).toMatchObject({ reached: true, capped: false, interrupted: false });
    const inWindow = r.value.posts.filter((p) => !p.created || Date.parse(p.created) >= SINCE);
    expect(inWindow).toHaveLength(300); // every real post held
    expect(r.value.posts.length).toBeLessThanOrEqual(1200 + 300); // the backlog past the first 12 pages is dropped, not held
  });
  it("a walk that still does not reach the window after the extra pages says capped, with a cursor to go on from", async () => {
    const r = await walkDown(studio(busy(5000)).client, { downTo: SINCE - 1000 * H, skimPages: 3 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.fill).toMatchObject({ capped: true, reached: false });
    expect(r.value.next).toBe(`c${FILL_MAX_PAGES + 3}`);
  });
  it("a failure in the extra pages keeps the first pages and says capped, not interrupted", async () => {
    const s = studio(busy(5000), { failAtPage: FILL_MAX_PAGES + 2 });
    const r = await walkDown(s.client, { downTo: SINCE - 1000 * H });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.fill).toMatchObject({ capped: true, interrupted: false, reached: false });
    expect(r.value.posts.length).toBeGreaterThanOrEqual(FILL_MAX_PAGES * 100);
  });
  it("5. a walk that fails at a later page (the list kept changing) keeps what it has and says it was cut off; no second walk is made", async () => {
    const s = studio(busy(350), { failAtPage: 2 });
    const r = await walkDown(s.client, { downTo: SINCE - 100 * H });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.fill).toMatchObject({ interrupted: true, reached: false });
    expect(r.value.posts).toHaveLength(200);
    expect(s.calls.walks).toBe(1);
  });
  it("a walk that fails at the first page is a failure with its message", async () => {
    const r = await walkDown(studio(busy(10), { failAtPage: 0 }).client, { downTo: SINCE });
    expect(r.kind).toBe("error");
  });
});

/** The digest's side: a pool, a fake Studio, and the one read a Refresh makes. */
function device(rows: () => ReadingPost[], pool: PostPool) {
  const sync = { lastFullAt: 0, readingMoved: false, movedWithoutNew: false };
  const requests = { fill: 0, load: 0 };
  let held: { posts: ReadingPost[]; mentions: never[] } | null = null;
  const coverage: { v: Coverage | null } = { v: null };
  const refresh = async (now: number, failAt?: number) => {
    const s = studio(rows(), failAt === undefined ? {} : { failAtPage: failAt });
    const host = {
      load: async () => {
        requests.load++;
        const r = await s.client.listReading(1, undefined, { pageSize: 100 }); // the feed's quick read: the newest page
        return r.kind === "ok" ? { ok: true as const, data: { posts: r.value.posts, mentions: [], note: "", studioOrigin: null, incremental: true, mentionsFetched: false } } : { ok: false as const, message: r.kind };
      },
      fill: async (o: { downTo: number; maxPages: number }) => {
        requests.fill += 1;
        const r = await walkDown(s.client, { downTo: o.downTo, maxPages: o.maxPages });
        return r.kind === "ok" ? { ok: true as const, data: { posts: r.value.posts, mentions: [], note: "", studioOrigin: null }, fill: r.value.fill } : { ok: false as const, message: r.kind };
      },
    };
    const plan = { since: SINCE, coverage: coverage.v, retainedOnly: held ? (await pool.retain(held.posts)).retainedOnly : 0 };
    const read = await readListAfter(host as never, held, sync, true, now, needsFill(plan, sync.readingMoved) ? plan : undefined);
    if (!read.ok) return read;
    held = { posts: read.list.posts, mentions: [] };
    if (read.fill) coverage.v = coverageOf(SINCE, read.fill, now);
    const merged = await pool.retain(read.list.posts);
    return { ok: true as const, posts: merged.posts, retainedOnly: merged.retainedOnly, walks: s.calls.walks };
  };
  return { refresh, sync, requests, coverage, setHeld: (p: ReadingPost[]) => (held = { posts: p, mentions: [] }) };
}
const memoryPorts = () => {
  let file: string | null = null;
  return { read: async (): Promise<unknown> => (file === null ? null : (JSON.parse(file) as unknown)), write: async (t: string): Promise<void> => void (file = t) };
};

describe("a Refresh fills the window once, then reads only what moved", () => {
  it("a device that never saw the window walks down to its start; the next Refresh reads the newest only (no second walk down)", async () => {
    const rows = [...busy(350), ...Array.from({ length: 80 }, (_, i) => post(2000 + i, SINCE - (i + 1) * 60_000))];
    const d = device(() => rows, new PostPool(memoryPorts(), () => NOW));
    const first = await d.refresh(NOW);
    expect(first.ok && first.posts.filter((p) => Date.parse(p.observedAt) >= SINCE)).toHaveLength(350);
    expect(d.requests.fill).toBe(1);
    expect(d.coverage.v).toMatchObject({ complete: true });
    await d.refresh(NOW + 70_000);
    expect(d.requests.fill).toBe(1); // covered: the quick read is the feed's own, the fill is not asked again
  });
  it("6. a fill cut off by an error keeps what it read and records the gap; the next Refresh walks down again and completes it", async () => {
    const rows = busy(350);
    const d = device(() => rows, new PostPool(memoryPorts(), () => NOW));
    const cut = await d.refresh(NOW, 2);
    expect(cut.ok && cut.posts).toHaveLength(200);
    expect(d.coverage.v).toMatchObject({ complete: false, interrupted: true });
    const next = await d.refresh(NOW + 70_000);
    expect(next.ok && next.posts).toHaveLength(350);
    expect(d.coverage.v).toMatchObject({ complete: true });
    expect(d.requests.fill).toBe(2);
  });
});

describe("freshness of retained posts (each against a post outside the newest 200)", () => {
  /** 350 posts in the window; the device holds all of them once, then the saved list shrinks to the newest 200 and the Studio changes the oldest of them. */
  const setup = async () => {
    const rows = busy(350);
    const pool = new PostPool(memoryPorts(), () => NOW);
    const d = device(() => rows, pool);
    await d.refresh(NOW); // the first fill
    const target = rows[349] as ReadingPost; // the oldest of the window: outside the newest 200
    d.setHeld(rows.slice(0, 200)); // a restart: the saved list holds the newest 200, the pool the rest
    return { rows, pool, d, target };
  };
  const find = (posts: ReadingPost[], id: string) => posts.find((p) => p.remoteId === id);
  it("1. marked read on another device: shown read after the reconciliation walk (the counters moved)", async () => {
    const { rows, d, target } = await setup();
    rows[349] = { ...target, readVersion: 1 };
    d.sync.readingMoved = true;
    const r = await d.refresh(NOW + 700_000);
    expect(r.ok && find(r.posts, target.remoteId)?.readVersion).toBe(1);
    expect(d.requests.fill).toBe(2); // the first fill and this one: no other request
  });
  it("2. withdrawn: shown as a retraction", async () => {
    const { rows, d, target } = await setup();
    rows[349] = { ...target, withdrawn: true };
    d.sync.readingMoved = true;
    const r = await d.refresh(NOW + 700_000);
    if (!r.ok) throw new Error("no list");
    const m = buildDaily(r.posts, [], SINCE, NOW);
    expect(m.retractions.map((x) => x.post.remoteId)).toContain(target.remoteId);
  });
  it("3. revised (version 2, read at 1): appears under Corrections", async () => {
    const { rows, d, target } = await setup();
    rows[349] = { ...target, version: 2, readVersion: 1 };
    d.sync.readingMoved = true;
    const r = await d.refresh(NOW + 700_000);
    if (!r.ok) throw new Error("no list");
    const seen = noteVersions({}, r.posts, NOW + 700_000).map;
    const m = buildDaily(r.posts, [], SINCE, NOW + 700_000, undefined, SINCE + 24 * H, { versions: (id) => seen[id] });
    expect(m.corrections.map((x) => x.post.remoteId)).toContain(target.remoteId);
  });
  it("without the counters having moved a retained post is not re-read: the quick read is all that is asked", async () => {
    const { rows, d, target } = await setup();
    rows[349] = { ...target, readVersion: 1 };
    const r = await d.refresh(NOW + 700_000);
    expect(d.requests.fill).toBe(1);
    expect(r.ok && find(r.posts, target.remoteId)?.readVersion).toBeNull(); // the snapshot, until the counters move
  });
});

describe("the digest's read always asks for the owner's own posts (#424)", () => {
  it("the walk down and the quick read both ask, even when a list is already held", async () => {
    const asked: Array<{ own?: boolean; ownAlways?: boolean; mentions?: boolean }> = [];
    const host = {
      load: async (_p: unknown, o: { own?: boolean; ownAlways?: boolean }) => (asked.push({ own: o.own, ownAlways: o.ownAlways, mentions: (o as { mentions?: boolean }).mentions }), { ok: true as const, data: { posts: [], mentions: [], note: "", studioOrigin: null, incremental: true, mentionsFetched: false } }),
      fill: async (o: { own: boolean; mentions: boolean }) => (asked.push({ own: o.own, mentions: o.mentions }), { ok: true as const, data: { posts: [], mentions: [], note: "", studioOrigin: null }, fill: { oldest: null, ended: true, reached: false, capped: false, interrupted: false } }),
    };
    const sync = { lastFullAt: 0, readingMoved: false, movedWithoutNew: false };
    const held = { posts: [], mentions: [] };
    await readListAfter(host, held, sync, true, 1_000_000, { since: 0, coverage: null, retainedOnly: 0 });
    await readListAfter(host, held, { ...sync, lastFullAt: 999_999 }, true, 1_000_000);
    expect(asked).toEqual([{ own: true, mentions: true }, { own: true, ownAlways: true, mentions: true }]); // a tapped Refresh reads the mentions too (#422)
  });
});
