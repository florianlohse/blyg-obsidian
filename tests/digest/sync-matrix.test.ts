// Reader sync phase 0 (hub decision READER-SYNC-DECISION-2026-12-15): the late-edition delivery matrix as a permanent regression.
// Device B opens the Daily while the creator A's key `M` and three disjoint batches of posts (0, 1, 2) reach it in every one of the 24 orders.
// The transport is simulated (the plugin has no post transport through the vault). Real SyncedDigest, Editions, data updater and write path run
// with fake files, clock and provider. Cases that fail today are `it.fails` and name the phase that fixes them (never skipped): when a phase
// makes one pass, vitest reports it, and the marker is changed to `it`.
process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { DataJson, T0, device, provider, world, type Device } from "./sync-harness";
import type { ReadingPost } from "../../src/studio/reading";

const A = "devAaaa";
const B = "devBbbb";
const C = "devCccc";
type Mode = "none" | "hold1" | "hold5" | "noM";
const perms = <T>(x: T[]): T[][] => (x.length ? x.flatMap((v, i) => perms(x.filter((_, k) => k !== i)).map((a) => [v, ...a])) : [[]]);
const ORDERS = perms<"M" | 0 | 1 | 2>(["M", 0, 1, 2]);
/** Story membership and singles of an edition, ignoring order. */
const view = (g: { clusters: Array<{ posts: ReadingPost[] }>; mixed: ReadingPost[] }): string =>
  g.clusters.map((c) => c.posts.map((p) => p.remoteId).sort().join(",")).sort().join("|") + ";" + g.mixed.map((p) => p.remoteId).sort().join(",");

async function creator() {
  const prov = provider();
  const da = new DataJson();
  const a = device(A, "x", prov, T0, { data: da });
  const w = world().items;
  const ia = await a.editions.open(w);
  await a.write(ia.grouped.clusters, ia.grouped.mixed);
  return { prov, da, a, w, source: view(ia.grouped), id: ia.id, requests: prov.requests.length };
}

/** Run one delivery schedule on device B; returns the final open, a reopen with every post, and the fake provider's request count for an explicit write. */
async function deliver(order: Array<"M" | 0 | 1 | 2>, mode: Mode, step: number, c: Awaited<ReturnType<typeof creator>>) {
  const d = new DataJson();
  const b: Device = device(B, "x", c.prov, T0 + 60_000, { data: d, hold: mode === "hold1" || mode === "hold5", settle: async () => undefined });
  const held = mode === "hold1" || mode === "hold5";
  const posts: ReadingPost[] = [];
  let x: Awaited<ReturnType<Device["editions"]["open"]>> | undefined;
  let t = 0;
  for (const k of order) {
    if (held && t > 0) for (let j = 1; j < step && x?.checking; j++) {
      b.setNow(T0 + 60_000 + (t - step + j) * 1000);
      x = await b.editions.open(posts);
    }
    b.setNow(T0 + 60_000 + t * 1000);
    t += held ? step : 1;
    if (k === "M") { if (mode !== "noM") d.arrive(c.da, A); } else posts.push(...c.w.slice(k * 3, k * 3 + 3));
    x = await b.editions.open(posts);
  }
  const before = c.prov.requests.length;
  const re = await b.editions.open(c.w); // reopen with all nine rows
  const opened = c.prov.requests.length - before;
  await b.write(re.grouped.clusters, re.grouped.mixed);
  return { b, d, last: x!, re, opened, writeRequests: c.prov.requests.length - before - opened };
}

describe("edition delivery matrix: device B against creator A, all 24 orders of M and batches 0, 1, 2", () => {
  it("control: the creator's own edition is stable (nothing sent when A reopens)", async () => {
    const c = await creator();
    const n = c.prov.requests.length;
    await c.a.editions.open(c.w);
    expect(c.prov.requests.length).toBe(n);
  });

  it("production hold, 1 s steps: every order ends with A's grouping and no request", async () => {
    const c = await creator();
    for (const o of ORDERS) {
      const r = await deliver(o, "hold1", 1, c);
      expect(view(r.re.grouped), o.join("")).toBe(c.source);
      expect(r.opened, o.join("")).toBe(0);
      expect(r.writeRequests, o.join("")).toBe(0);
    }
  });

  // Phase 2 (#493): informed beats blind in the join. Today 16 of 24 match with 5 s steps, 8 request fresh text.
  it.fails("production hold, 5 s steps: 24/24 match A's grouping, no request on open or explicit write [fixed by phase 2]", async () => {
    const c = await creator();
    const bad: string[] = [];
    for (const o of ORDERS) {
      const r = await deliver(o, "hold5", 5, c);
      if (view(r.re.grouped) !== c.source || r.opened !== 0 || r.writeRequests !== 0) bad.push(o.join(""));
    }
    expect(bad).toEqual([]);
  });

  it("the named case 0 → 2 → M → 1 at 5 s steps (hold spent before M) is pinned as a known divergence [phase 2]", async () => {
    const c = await creator();
    const r = await deliver([0, 2, "M", 1], "hold5", 5, c);
    // Today B's blind edition out-stamps A's grouping, and an explicit write pays for fresh text. Phase 2 must flip both lines (then change this test to toBe(c.source) and 0).
    expect(view(r.re.grouped) === c.source && r.writeRequests === 0).toBe(false);
  });

  it.fails("the named case 0 → 2 → M → 1 ends on A's grouping with no request [fixed by phase 2]", async () => {
    const c = await creator();
    const r = await deliver([0, 2, "M", 1], "hold5", 5, c);
    expect(view(r.re.grouped)).toBe(c.source);
    expect(r.writeRequests).toBe(0);
  });

  // Without any hold the grouping depends on arrival order (8/24 match today). Phase 2 makes it a function of the set of states.
  it.fails("no hold: 24/24 match A's grouping [fixed by phase 2]", async () => {
    const c = await creator();
    const bad: string[] = [];
    for (const o of ORDERS) {
      const r = await deliver(o, "none", 1, c);
      if (view(r.re.grouped) !== c.source) bad.push(o.join(""));
    }
    expect(bad).toEqual([]);
  });

  it("no hold: every order still delivers all nine posts (nothing lost, whatever the grouping)", async () => {
    const c = await creator();
    for (const o of ORDERS) {
      const r = await deliver(o, "none", 1, c);
      const n = r.re.grouped.clusters.reduce((s, k) => s + k.posts.length, 0) + r.re.grouped.mixed.length;
      expect(n, o.join("")).toBe(9);
    }
  });

  it("no-M control: when A's key never arrives, B makes its own edition after the bound and is standalone-correct", async () => {
    const c = await creator();
    for (const o of ORDERS) {
      const r = await deliver(o, "noM", 1, c);
      const n = r.re.grouped.clusters.reduce((s, k) => s + k.posts.length, 0) + r.re.grouped.mixed.length;
      expect(n, o.join("")).toBe(9);
      expect(r.d.json["digestSync_" + B] ?? r.d.text).toBeDefined();
    }
  });
});

describe("two independent creators on one day", () => {
  it("A (earlier) and C (later) each make an edition blind; B joins both and every device ends on the earlier creator", async () => {
    const prov = provider();
    const da = new DataJson();
    const dc = new DataJson();
    const w = world().items;
    const a = device(A, "x", prov, T0, { data: da });
    const cdev = device(C, "x", prov, T0 + 120_000, { data: dc });
    const ia = await a.editions.open(w);
    const ic = await cdev.editions.open(w.slice().reverse());
    expect(ia.id).toBe(ic.id);
    const d = new DataJson();
    d.arrive(da, A);
    d.arrive(dc, C);
    const b = device(B, "x", prov, T0 + 300_000, { data: d, settle: async () => undefined });
    const ib = await b.editions.open(w);
    expect(b.sync.info(ia.id).made?.device).toBe(A); // who made the edition: the earliest creator, on every device
    expect(b.sync.info(ia.id).others).toBe(2);
    expect(ib.grouped.clusters.length).toBeGreaterThan(0);
  });
  // Phase 2: the grouping, not only the creator, converges on A's.
  it.fails("the grouping of the later blind creator yields to the earlier creator's, in either arrival order [fixed by phase 2]", async () => {
    const prov = provider();
    const da = new DataJson();
    const dc = new DataJson();
    const w = world().items;
    const a = device(A, "x", prov, T0, { data: da });
    const cdev = device(C, "x", prov, T0 + 120_000, { data: dc });
    const ia = await a.editions.open(w);
    // C makes its edition from a different subset first, so its grouping differs from A's
    await cdev.editions.open(w.slice(0, 3));
    const source = view(ia.grouped);
    for (const order of [[A, C], [C, A]] as const) {
      const d = new DataJson();
      for (const who of order) d.arrive(who === A ? da : dc, who);
      const b = device(B, "x", prov, T0 + 300_000, { data: d, settle: async () => undefined });
      expect(view((await b.editions.open(w)).grouped), order.join()).toBe(source);
    }
  });
});
