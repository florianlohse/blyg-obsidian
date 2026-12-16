// Reader sync phase 4: posts the edition names and this device does not hold are fetched from the Studio by id (app/readerMissing.ts), against a scripted Studio.
import { describe, expect, it } from "vitest";
import { createMissingFetcher, MISSING_BUDGET_MS, MISSING_PARALLEL, MISSING_PER_OPEN, MISSING_RETRY_MS, missingNote } from "../../src/app/readerMissing";
import type { ReaderStudio } from "../../src/app/readerService";
import type { StudioClient } from "../../src/studio/client";
import type { StudioResult } from "../../src/studio/types";

const ok = <T>(value: T): StudioResult<T> => ({ kind: "ok", value });
const rowOf = (id: string, over: Record<string, unknown> = {}) => ({ remoteId: id, kind: "fragment", state: "current", version: 2, created: "2030-01-02T03:04:05Z", observedAt: "2030-01-02T03:04:06Z", contentHtml: `<p>${id}</p>`, contentMd: id, author: { name: "Ada", url: "https://a.example.com/" }, page: `f/${id}/`, stubOf: null, ...over });

interface Script {
  item?: (sub: string, id: string) => unknown;
  sub?: (sub: string) => unknown;
}
function setup(script: Script, opts: { build?: ReaderStudio; now?: () => number } = {}) {
  const calls: string[] = [];
  let inflight = 0;
  let peak = 0;
  const client = {
    getSubscription: async (sub: string) => (calls.push(`sub ${sub}`), (script.sub ?? (() => ok({ id: sub, kind: "blyg", origin: `https://${sub}.example.com/`, title: `Blyg ${sub}` })))(sub)),
    getImported: async (sub: string, id: string) => {
      calls.push(`item ${sub}/${id}`);
      peak = Math.max(peak, ++inflight);
      await new Promise((r) => setTimeout(r, 1));
      inflight--;
      const got = (script.item ?? ((_s: string, i: string) => ok({ id: i, row: rowOf(i) })))(sub, id);
      if (got instanceof Error) throw got;
      return got;
    },
  } as unknown as StudioClient;
  const build: ReaderStudio = opts.build ?? { ok: true, studio: { client, address: { origin: "https://studio.example.com" } } };
  const fetcher = createMissingFetcher({ build: () => build, now: opts.now ?? (() => 1000) });
  return { fetcher, calls, peak: () => peak };
}
const refs = (n: number, sub = "s1") => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, sub }));

describe("fetching missing posts by id", () => {
  it("builds a reading row from the by-id answer and the subscription", async () => {
    const t = setup({});
    const got = await t.fetcher.fetch([{ id: "p1", sub: "s1" }]);
    expect(got.unresolved).toEqual([]);
    expect(got.posts).toHaveLength(1);
    expect(got.posts[0]).toMatchObject({ subscriptionId: "s1", subscriptionTitle: "Blyg s1", origin: "https://s1.example.com/", remoteId: "p1", version: 2, withdrawn: false, readVersion: null, authorName: "Ada", created: "2030-01-02T03:04:05Z" });
  });
  it("asks for each blyg once, then for each post once, six at a time", async () => {
    const t = setup({});
    const got = await t.fetcher.fetch(refs(20));
    expect(got.posts).toHaveLength(20);
    expect(t.calls.filter((c) => c.startsWith("sub "))).toEqual(["sub s1"]);
    expect(t.calls.filter((c) => c.startsWith("item "))).toHaveLength(20);
    expect(t.peak()).toBeLessThanOrEqual(MISSING_PARALLEL);
    expect(t.peak()).toBeGreaterThan(1);
    // a second open asks for nothing it already holds
    const again = await t.fetcher.fetch(refs(20));
    expect(again.posts).toHaveLength(20);
    expect(t.calls.filter((c) => c.startsWith("item "))).toHaveLength(20);
  });
  it("is bounded per open: the rest is deferred, not asked", async () => {
    const t = setup({});
    const got = await t.fetcher.fetch(refs(MISSING_PER_OPEN + 5));
    expect(got.posts).toHaveLength(MISSING_PER_OPEN);
    expect(got.unresolved.filter((u) => u.why === "deferred")).toHaveLength(5);
    expect(t.fetcher.facts()).toMatchObject({ named: MISSING_PER_OPEN + 5, fetched: MISSING_PER_OPEN, unresolved: 5 });
  });
  it("starts no new request after the time budget", async () => {
    let clock = 0;
    const t = setup({ item: (_s, i) => ((clock += MISSING_BUDGET_MS), ok({ id: i, row: rowOf(i) })) }, { now: () => clock });
    const got = await t.fetcher.fetch(refs(30));
    expect(got.posts.length).toBeLessThan(30);
    expect(got.posts.length + got.unresolved.filter((u) => u.why === "deferred").length).toBe(30);
  });
  it("names why a post could not be had: not imported yet, unfollowed, offline, refused", async () => {
    const t = setup({
      sub: (s) => (s === "gone" ? { kind: "not-found" } : s === "down" ? { kind: "error", status: 0, message: "net" } : ok({ id: s, kind: "blyg", origin: "https://x.example.com/", title: "X" })),
      item: (_s, id) => (id === "missing" ? { kind: "not-found" } : id === "denied" ? { kind: "unauthorized", message: "no" } : id === "boom" ? new Error("net") : ok({ id, row: rowOf(id) })),
    });
    const got = await t.fetcher.fetch([{ id: "missing", sub: "s1" }, { id: "a", sub: "gone" }, { id: "b", sub: "down" }, { id: "denied", sub: "s1" }, { id: "boom", sub: "s1" }, { id: "fine", sub: "s1" }]);
    expect(got.posts.map((p) => p.remoteId)).toEqual(["fine"]);
    const why = Object.fromEntries(got.unresolved.map((u) => [u.id, u.why]));
    expect(why).toEqual({ missing: "not-imported", a: "unfollowed", b: "offline", denied: "refused", boom: "offline" });
    expect(missingNote(got.unresolved)).toMatch(/needs? a connection|need a connection/);
  });
  it("does not ask again for what was not had until the retry gap has passed", async () => {
    let clock = 0;
    const t = setup({ item: () => ({ kind: "not-found" }) }, { now: () => clock });
    await t.fetcher.fetch([{ id: "p", sub: "s1" }]);
    clock += 1000;
    const second = await t.fetcher.fetch([{ id: "p", sub: "s1" }]);
    expect(second.unresolved).toMatchObject([{ id: "p", why: "not-imported" }]);
    expect(t.calls.filter((c) => c.startsWith("item "))).toHaveLength(1);
    clock += MISSING_RETRY_MS;
    await t.fetcher.fetch([{ id: "p", sub: "s1" }]);
    expect(t.calls.filter((c) => c.startsWith("item "))).toHaveLength(2);
  });
  it("shows a withdrawn post as withdrawn", async () => {
    const t = setup({ item: (_s, id) => ok({ id, row: rowOf(id, { state: "tombstone" }) }) });
    expect((await t.fetcher.fetch([{ id: "w", sub: "s1" }])).posts[0]).toMatchObject({ withdrawn: true });
  });
  it("refuses an answer it cannot read, and makes no request without a Studio", async () => {
    const bad = setup({ item: (_s, id) => ok({ id }) });
    expect((await bad.fetcher.fetch([{ id: "x", sub: "s1" }])).unresolved).toMatchObject([{ why: "refused" }]);
    const none = setup({}, { build: { ok: false, message: "Connect a Studio first." } });
    expect((await none.fetcher.fetch([{ id: "x", sub: "s1" }])).unresolved).toMatchObject([{ why: "refused" }]);
    expect(none.calls).toEqual([]);
  });
});
