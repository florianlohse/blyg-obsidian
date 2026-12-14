process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { PostPool, RETAIN_MAX, RETAIN_MS, coverageNote, coverageOf, needsFill, retainPosts, type Coverage } from "../../src/digest/editionPosts";
import type { ReadingPost } from "../../src/studio/reading";

// Increment 3c: the edition keeps its inputs. A device keeps the posts of the days it has read in a small local file (plugin storage, one per device), so a list that holds only the newest 200
// posts cannot take posts out of the edition. Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;
const iso = (t: number): string => new Date(t).toISOString();
let n = 0;
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: iso(NOW - 2 * H), created: null, isReply: false, stubTarget: null, contentHtml: `<p>Words number ${n} about a subject of its own, long enough to count.</p>`, contentMd: "# body", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const at = (h: number, over: Partial<ReadingPost> = {}): ReadingPost => post({ observedAt: iso(NOW - h * H), ...over });

describe("retainPosts", () => {
  it("the edition's posts are the list's and the retained posts the list no longer holds, each once", () => {
    const a = at(1);
    const b = at(5);
    const c = at(30);
    const first = retainPosts([], [a, b, c], NOW);
    const next = retainPosts(first.pool, [a], NOW + H); // a cold start: the saved list holds only the newest
    expect(next.posts.map((p) => p.remoteId).sort()).toEqual([a, b, c].map((p) => p.remoteId).sort());
    expect(next.retainedOnly).toBe(2);
    expect(new Set(next.posts.map((p) => p.remoteId)).size).toBe(next.posts.length);
  });
  it("the list's row wins for what can change: version, read mark and withdrawn; the snapshot updates from it", () => {
    const old = at(5, { remoteId: "r".repeat(26) });
    const first = retainPosts([], [old], NOW);
    const fresh = { ...old, version: 2, readVersion: 1, withdrawn: true };
    const next = retainPosts(first.pool, [fresh], NOW + H);
    expect(next.posts[0]).toMatchObject({ version: 2, readVersion: 1, withdrawn: true });
    const later = retainPosts(next.pool, [], NOW + 2 * H); // not in the list now: the snapshot is what the list last said
    expect(later.posts[0]).toMatchObject({ version: 2, readVersion: 1, withdrawn: true });
  });
  it("keeps no body Markdown, and drops what is older than RETAIN_MS and beyond RETAIN_MAX; the owner's own posts are kept like the rest (#424)", () => {
    const own = at(1, { own: true });
    const old = at(RETAIN_MS / H + 5);
    const keep = at(2);
    const r = retainPosts([], [own, old, keep], NOW);
    expect(r.pool.map((p) => p.remoteId)).toEqual([own.remoteId, keep.remoteId]);
    expect(r.pool.every((p) => p.contentMd === "")).toBe(true);
    expect(r.posts.map((p) => p.remoteId)).toContain(own.remoteId); // the list's own posts pass through to the page as before
    const many = Array.from({ length: RETAIN_MAX + 50 }, (_, i) => at(1 + (i % 60) / 10));
    expect(retainPosts([], many, NOW).pool).toHaveLength(RETAIN_MAX);
  });
  it("a retained post is old by the later of its two times, so a post created long ago but first seen today stays", () => {
    const p = at(2, { created: iso(NOW - 10 * 24 * H) });
    expect(retainPosts([], [p], NOW).pool).toHaveLength(1);
  });
});

describe("coverage and the first fill", () => {
  const since = NOW - 29 * H;
  it("is complete when the walk reached the window's start or the list ended; incomplete when it hit its cap or was cut off", () => {
    const base = { oldest: since - H, ended: false, reached: false, capped: false, interrupted: false };
    expect(coverageOf(since, { ...base, reached: true }, NOW)).toMatchObject({ complete: true });
    expect(coverageOf(since, { ...base, ended: true }, NOW)).toMatchObject({ complete: true });
    expect(coverageOf(since, { ...base, capped: true }, NOW)).toMatchObject({ complete: false, capped: true });
    expect(coverageOf(since, { ...base, interrupted: true }, NOW)).toMatchObject({ complete: false, interrupted: true });
  });
  it("a walk down to the window's start is needed when none was made for it, when the last one was incomplete, or when the Studio's counters moved and posts are held only here", () => {
    const done: Coverage = { since, at: NOW, complete: true, ended: false, capped: false, interrupted: false, oldest: since - H };
    expect(needsFill({ since, coverage: null, retainedOnly: 0 }, false)).toBe(true);
    expect(needsFill({ since, coverage: { ...done, since: since - 1 }, retainedOnly: 0 }, false)).toBe(true); // another edition's window
    expect(needsFill({ since, coverage: { ...done, complete: false }, retainedOnly: 0 }, false)).toBe(true);
    expect(needsFill({ since, coverage: done, retainedOnly: 0 }, false)).toBe(false);
    expect(needsFill({ since, coverage: done, retainedOnly: 3 }, false)).toBe(false);
    expect(needsFill({ since, coverage: done, retainedOnly: 3 }, true)).toBe(true);
    expect(needsFill({ since, coverage: done, retainedOnly: 0 }, true)).toBe(false);
  });
});

describe("PostPool", () => {
  const ports = () => {
    let file: string | null = null;
    let writes = 0;
    return { read: async (): Promise<unknown> => (file === null ? null : (JSON.parse(file) as unknown)), write: async (t: string): Promise<void> => void (writes++, (file = t)), get writes() { return writes; }, set file(t: string | null) { file = t; }, get size() { return file?.length ?? 0; } };
  };
  it("is read once, written only when something changed, and survives a restart", async () => {
    const p = ports();
    const a = at(1);
    const b = at(6);
    const pool = new PostPool(p, () => NOW);
    expect((await pool.retain([a, b])).retainedOnly).toBe(0);
    expect(p.writes).toBe(1);
    await pool.retain([a, b]);
    expect(p.writes).toBe(1);
    const again = new PostPool(p, () => NOW + H);
    const r = await again.retain([a]); // a new session: the saved list holds one
    expect(r.posts.map((x) => x.remoteId).sort()).toEqual([a.remoteId, b.remoteId].sort());
    expect(r.retainedOnly).toBe(1);
  });
  it("keeps the coverage with the posts", async () => {
    const p = ports();
    const since = NOW - 29 * H;
    const cov: Coverage = { since, at: NOW, complete: false, ended: false, capped: true, interrupted: false, oldest: since + H };
    await new PostPool(p, () => NOW).setCoverage(cov);
    expect(await new PostPool(p, () => NOW).coverage()).toEqual(cov);
  });
  it("a damaged file is an empty pool", async () => {
    const p = ports();
    p.file = "{ not json";
    const pool = new PostPool(p, () => NOW);
    expect((await pool.retain([at(1)])).retainedOnly).toBe(0);
    expect(await pool.coverage()).toBeNull();
  });
  it("8. a fortnight of busy days stays within budget: at most RETAIN_MAX posts, about 1.9 KB a post (measured on a device: 1.9 KB), so at most about 2.3 MB", async () => {
    const p = ports();
    let size = 0;
    for (let day = 0; day < 14; day++) {
      const now = NOW + day * 24 * H;
      const list = Array.from({ length: 200 }, (_, i) => post({ observedAt: iso(now - (i % 24) * H - i * 1000), contentHtml: `<p>${"A line of a stranger's words, about seventy characters in all. ".repeat(25)}</p>` }));
      const pool = new PostPool(p, () => now);
      const r = await pool.retain(list);
      expect(r.posts.length).toBeLessThanOrEqual(list.length + RETAIN_MAX);
      size = p.size;
    }
    const final = JSON.parse(JSON.stringify(await p.read())) as { posts: unknown[] };
    expect(final.posts.length).toBeLessThanOrEqual(RETAIN_MAX);
    const perPost = size / final.posts.length;
    expect(perPost).toBeGreaterThan(1700); // the fixture is of the measured size (a real post: 1.9 KB in the file), so the budget below is not a flattering one
    expect(perPost).toBeLessThan(2100);
    expect(size).toBeLessThan(RETAIN_MAX * 2100); // the budget: at most about 2.5 MB (1200 posts at about 1.9 KB: about 2.3 MB)
  });
});

describe("coverageNote (#446): says what may be missing, why, and what to do", () => {
  const cov = (over: Partial<Coverage>): Coverage => ({ since: 0, at: 0, complete: false, ended: false, capped: false, interrupted: false, oldest: null, ...over });
  it("is silent when the window was read", () => {
    expect(coverageNote(null)).toBeNull();
    expect(coverageNote(cov({ complete: true }))).toBeNull();
  });
  it("a cut-off read: the posts shown are whole, the oldest did not arrive, update again", () => {
    expect(coverageNote(cov({ interrupted: true }))).toMatch(/stopped answering.*posts shown are whole.*Update again/);
  });
  it("a read that hit its page cap points to the Feed's older posts, not to a tap that would stop at the same place", () => {
    expect(coverageNote(cov({ capped: true }))).toMatch(/further back than one update reads.*Load older posts/);
  });
  it("any other unfinished read still names what is affected and what to do", () => {
    expect(coverageNote(cov({}))).toMatch(/older posts of this edition may be missing.*Update again/);
  });
});
