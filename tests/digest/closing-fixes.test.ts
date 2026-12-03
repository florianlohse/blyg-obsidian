process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { keyOf, trimState, buildPayload, readKeys } from "../../src/digest/sync/dataKey";
import { emptyState, type EdState } from "../../src/digest/sync/state";
import { autoDue } from "../../src/digest/autoWrite";
import { emptyStore, type LlmStore } from "../../src/digest/llm";
import { checkLines } from "../../src/digest/sync/line";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import { recordFactsOf } from "../../src/digest/reportFacts";
import { DataJson, T0, device, mkPost, provider, world, ship, type Device } from "./sync-harness";

// The closing fixes of the digest spike (PR A): the marker keeps the automatic attempt, a device that cannot send never claims it, the claim names its device, and the key carries the build.
// Two invented blygs, "Ann's notes" and "Bo's log"; no real names.
const SETTINGS = { useAi: true, autoWrite: true, endpoint: "https://api.example.com/", dailyTokenCeiling: 0 };
const consented = (store: LlmStore): LlmStore => ({ ...store, consent: { host: "api.example.com", model: "test-model", at: 1 } });
/** The device's store records consent for the endpoint's host (what the person gave in the Daily's consent step). */
const withConsent = <T extends Device>(d: T): T => ((d.local.store = consented(d.local.store)), d);
const canSend = (d: Device): boolean => (d.llm.getKey() ?? "").trim() !== "";
const storyRequests = (r: Array<{ body?: string }>): number => r.filter((x) => !(x.body ?? "").includes("<story id=") && (x.body ?? "").includes("<cluster id=")).length;

/** What the Daily's automatic step does on a device: claim the one attempt if it is due and this device can send; then write. Returns whether it ran. */
async function autoStep(d: Device, count: number, items: Parameters<Device["editions"]["open"]>[0]): Promise<boolean> {
  const ed = await d.editions.open(items);
  const claimed = await d.editions.claimAuto((rec) => autoDue(SETTINGS, rec, d.local.store, count, canSend(d)), d.id);
  if (claimed) await d.write(ed.grouped.clusters, ed.grouped.mixed, { auto: true });
  return claimed;
}

const itemsOf = (): ReturnType<typeof world>["items"] => {
  const w = world();
  const singles = Array.from({ length: 20 }, (_, i) => mkPost(`Bo's log, entry ${i} about ${["tides", "kilns", "orchards"][i % 3]} number ${i * 7919}`, { authorName: "Bo" }));
  return [...w.items, ...singles];
};

describe("A1: the marker keeps `auto` and `lock`", () => {
  const state = (): EdState => {
    const s = emptyState(T0, "devAaaa", "", T0);
    s.posts = { p1: 1 };
    s.regs = {
      win: { v: 2, c: 1, d: "devAaaa" }, editor: { v: "x", c: 1, d: "devAaaa" }, order: { v: ["One"], c: 1, d: "devAaaa" }, "usage/devAaaa": { v: { tokens: 5, cost: 0 }, c: 1, d: "devAaaa" },
      auto: { v: { by: "devAaaa" }, c: 1, d: "devAaaa" }, lock: { v: { device: "devAaaa", label: "", since: 1, done: true }, c: 1, d: "devAaaa" }, "story/1": { v: 1, c: 1, d: "devAaaa" }, "place/p1": { v: "1", c: 1, d: "devAaaa" },
    };
    return s;
  };
  it("a trimmed-to-marker state still has the automatic attempt and the lock, and still no story", () => {
    const m = trimState(state(), "marker");
    expect(Object.keys(m.regs).sort()).toEqual(["auto", "editor", "lock", "order", "usage/devAaaa", "win"]);
    expect(m.posts).toEqual({});
  });

  it("an edition trimmed to the marker and adopted by a device with automatic writing on causes 0 story requests there", async () => {
    const prov = provider();
    const items = itemsOf();
    const probe = async (keyCap?: number) => {
      const da = new DataJson();
      const a = withConsent(device("devAaaa", "iPhone", prov, T0, { data: da, ...(keyCap ? { keyCap } : {}) }));
      const ed = await a.editions.open(items);
      expect(await a.editions.claimAuto(() => true, "devAaaa")).toBe(true);
      await a.write(ed.grouped.clusters, ed.grouped.mixed, { auto: true });
      return { a, da };
    };
    const full = await probe();
    const key = full.da.json[keyOf("devAaaa")] as { editions: EdState[] };
    const st = key.editions[0] as EdState;
    const envelope = JSON.stringify(key).length - JSON.stringify(st).length;
    const cap = JSON.stringify(trimState(st, "marker")).length + envelope;
    const t = await probe(cap);
    expect(t.a.sync.ownKeyTrim()).toBe("marker");
    const db = new DataJson();
    const b = withConsent(device("devBbbb", "iPad", prov, T0 + 3600_000, { data: db }));
    db.arrive(t.da, "devAaaa");
    const before = prov.requests.length;
    const ran = await autoStep(b, 5, items);
    expect(ran).toBe(false);
    expect(storyRequests(prov.requests.slice(before))).toBe(0);
    expect(prov.requests.length).toBe(before);
    expect((await b.editions.current())?.auto).toBeDefined(); // "automatic attempt: tried"
  });
});

describe("A2 (#353): a device that cannot send never claims the automatic attempt", () => {
  it("a keyless device that opens first leaves `auto` unset; a keyed device then writes once", async () => {
    const prov = provider();
    const items = itemsOf();
    const a = withConsent(device("devAaaa", "keyless", prov, T0, { key: null }));
    const b = withConsent(device("devBbbb", "keyed", prov, T0 + 60_000));
    expect(await autoStep(a, 5, items)).toBe(false);
    expect((await a.editions.current())?.auto).toBeUndefined();
    expect(prov.requests.length).toBe(0);
    ship(a, b);
    expect(await autoStep(b, 5, items)).toBe(true);
    expect((await b.editions.current())?.auto).toBeDefined();
    const n = prov.requests.length;
    expect(n).toBeGreaterThan(0);
    expect(await autoStep(b, 5, items)).toBe(false); // once
    expect(prov.requests.length).toBe(n);
  });

  it("a blank key counts as none; the pure rule says so", () => {
    const rec = { id: 1, createdAt: 1, n: 1, stories: [{ id: "s1", posts: ["x", "y"] }], mixed: [], seen: {} };
    expect(autoDue(SETTINGS, rec, consented(emptyStore()), 1, true)).toBe(true);
    expect(autoDue(SETTINGS, rec, consented(emptyStore()), 1, false)).toBe(false);
  });
});

describe("A3: the claim records its device; the report names it", () => {
  const T = Date.parse("2030-03-10T12:00:00Z");
  const page = (): PageFacts => ({
    listPosts: 0, refreshed: true, since: T - 29 * 3600_000, until: T, postCount: 0, added: 0, singles: 0, letters: 0, corrections: 0, retractions: 0, checking: false, viewingEarlier: false, aiOn: true, stories: [], sections: null, list: null, drawnLines: [], sync: { changeSeen: null, painted: T, paintedFrom: T },
    posts: { inWindow: 0, v1: 0, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [], createdDays: [], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } },
  });
  const host = (record: HostFacts["record"]): HostFacts => ({ version: "1.1.2-dev.22", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "api.example.com" }, consentAt: null, record, runs: [], key: { bytes: 1000, cap: 200_000 } });

  it("the claiming device's id travels to the other device, and the report says 'automatic attempt by <4 chars>'", async () => {
    const prov = provider();
    const items = itemsOf();
    const a = withConsent(device("devAaaa", "iPhone", prov, T0));
    const b = device("devBbbb", "iPad", prov, T0 + 60_000);
    await autoStep(a, 5, items);
    ship(a, b);
    await b.editions.open(items);
    const rec = await b.editions.current();
    expect(rec?.auto?.by).toBe("devAaaa");
    const text = digestReport(page(), host(recordFactsOf(rec)), T);
    expect(text).toContain("automatic attempt by devA");
    expect(text).not.toContain("devAaaa"); // four characters only
  });

  it("a claim from an older build names no device: the line reads as before", () => {
    const rec = { id: T, createdAt: T, n: 1, stories: [], mixed: [], seen: {}, auto: {} };
    const text = digestReport(page(), host(recordFactsOf(rec)), T);
    expect(text).toContain("automatic attempt: tried");
  });

  it("a later update of the mark (the failure note) keeps the device", async () => {
    const prov = provider();
    const items = itemsOf();
    const a = device("devAaaa", "iPhone", prov, T0, { key: "" });
    await a.editions.open(items);
    expect(await a.editions.claimAuto(() => true, "devAaaa")).toBe(true);
    await a.editions.update((await a.editions.current())?.id ?? 0, (e) => ({ ...e, auto: { ...e.auto, note: "failed" } }));
    expect((await a.editions.current())?.auto?.by).toBe("devAaaa");
  });
});

describe("A4: the key carries the plugin build; the device lines show it", () => {
  const twoDevices = async () => {
    const prov = provider();
    const items = itemsOf();
    const da = new DataJson();
    const db = new DataJson();
    const a = device("devAaaa", "iPhone", prov, T0, { data: da, build: "1.1.2-dev.18" });
    const b = device("devBbbb", "iPad", prov, T0 + 60_000, { data: db, build: "1.1.2-dev.22" });
    const ia = await a.editions.open(items);
    await a.write(ia.grouped.clusters, ia.grouped.mixed);
    const ib = await b.editions.open(items);
    await b.write(ib.grouped.clusters, ib.grouped.mixed, { resort: true });
    da.arrive(db, "devBbbb");
    db.arrive(da, "devAaaa");
    return { a, b, da, db };
  };

  it("the key has `build`, and it reads back", async () => {
    const { da } = await twoDevices();
    expect((da.json[keyOf("devAaaa")] as { build?: string }).build).toBe("1.1.2-dev.18");
    expect(readKeys(da.json).find((k) => k.device === "devAaaa")?.build).toBe("1.1.2-dev.18");
  });

  it("every device line shows a build; a device below this one's is marked 'older build', one above or equal is not", async () => {
    const { a, b } = await twoDevices();
    const seenByB = checkLines(await b.sync.devicesSeen(), b.sync.ownKeyBytes(), "1.1.2-dev.22");
    const mine = seenByB.find((l) => l.startsWith("This device")) ?? "";
    const other = seenByB.find((l) => l.startsWith("Another device devA")) ?? "";
    expect(mine).toContain("build 1.1.2-dev.22");
    expect(mine).not.toContain("older build");
    expect(other).toContain("build 1.1.2-dev.18");
    expect(other).toContain("older build");
    const seenByA = checkLines(await a.sync.devicesSeen(), a.sync.ownKeyBytes(), "1.1.2-dev.18");
    const newer = seenByA.find((l) => l.startsWith("Another device devB")) ?? "";
    expect(newer).toContain("build 1.1.2-dev.22");
    expect(newer).not.toContain("older build");
  });

  it("builds compare as numbers, and a release is above its own dev builds", async () => {
    const { b } = await twoDevices();
    const devices = await b.sync.devicesSeen();
    expect(checkLines(devices, null, "1.1.2-dev.100").find((l) => l.includes("devA"))).toContain("older build"); // 18 < 100, not "18" > "100"
    expect(checkLines(devices, null, "1.1.2").find((l) => l.includes("devA"))).toContain("older build"); // dev.18 < the release
    expect(checkLines(devices, null, "1.1.1").find((l) => l.includes("devA"))).not.toContain("older build");
  });

  it("a key without a build (an older version) reads, as 'build unknown'", async () => {
    const { b, db, da } = await twoDevices();
    const k = da.json[keyOf("devAaaa")] as Record<string, unknown>;
    delete k.build;
    db.text = JSON.stringify({ ...db.json, [keyOf("devAaaa")]: k });
    const lines = checkLines(await b.sync.devicesSeen(), b.sync.ownKeyBytes(), "1.1.2-dev.22");
    const other = lines.find((l) => l.startsWith("Another device devA")) ?? "";
    expect(other).toContain("build unknown");
    expect(other).not.toContain("older build");
  });

  it("buildPayload puts the build in the payload only when one is given", () => {
    const s = emptyState(T0, "devAaaa", "", T0);
    expect(buildPayload([s], "devAaaa", {}, 200_000, "1.1.2-dev.18")?.payload.build).toBe("1.1.2-dev.18");
    expect(buildPayload([s], "devAaaa")?.payload.build).toBeUndefined();
  });
});

describe("A2b: the write after a Refresh (which does not go through claimAuto) follows the same rules", () => {
  it("a keyless device's automatic-rules write leaves `auto` unset, so a keyed device still writes once", async () => {
    const prov = provider();
    const items = itemsOf();
    const a = withConsent(device("devAaaa", "keyless", prov, T0, { key: null }));
    const b = withConsent(device("devBbbb", "keyed", prov, T0 + 60_000));
    const ia = await a.editions.open(items);
    const o = await a.write(ia.grouped.clusters, ia.grouped.mixed, { auto: true }); // what Refresh -> writeMissing runs
    expect(o.status).toBe("failed");
    expect((await a.editions.current())?.auto).toBeUndefined();
    ship(a, b);
    expect(await autoStep(b, 5, items)).toBe(true);
  });

  it("a failed or refused automatic-rules write on a device with a key still marks the attempt, and names the device", async () => {
    const prov = provider();
    const items = itemsOf();
    const b = withConsent(device("devBbbb", "keyed", prov, T0, { ceiling: 1 })); // the daily ceiling refuses the run
    const ib = await b.editions.open(items);
    const o = await b.write(ib.grouped.clusters, ib.grouped.mixed, { auto: true });
    expect(o.status).not.toBe("ok");
    expect((await b.editions.current())?.auto?.by).toBe("devBbbb");
  });
});
