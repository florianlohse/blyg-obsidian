process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { buildDaily } from "../../src/digest/daily";
import { Editions } from "../../src/digest/editionHost";
import { parseEditions, type EditionRec } from "../../src/digest/edition";
import { VERSION_KEEP_MS, VersionMap, noteVersions, pruneVersions, type SeenVersion } from "../../src/digest/versionMap";
import { WINDOW_BY_CREATED, effectiveTime } from "../../src/digest/windowRule";
import { keyOf } from "../../src/digest/sync/dataKey";
import type { ReadingPost } from "../../src/studio/reading";
import { DataJson, T0, device, mkPost, provider, world } from "./sync-harness";

// Increment 3b: the page rules. The window follows a post's creation date (G1: the effective time is `created`, never later than `observedAt`; a post with no `created` uses `observedAt`),
// only for editions made after the update (G3: the edition carries the rule it was made with); a correction is a post the reader had read at an earlier version whose current version this
// device first saw inside the window, whatever its creation date (G2). Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;
const DAY = 24 * H;
const SINCE = NOW - 29 * H;
const iso = (t: number): string => new Date(t).toISOString();
let n = 0;
const post = (over: Partial<ReadingPost> & { text?: string } = {}): ReadingPost => {
  const { text, ...rest } = over;
  return {
    subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
    observedAt: iso(NOW - 2 * H), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text ?? `Words number ${n} about a subject of its own`}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...rest,
  };
};

describe("the effective time (G1)", () => {
  it("is `created`, never later than `observedAt`; a post with no `created` uses `observedAt`", () => {
    expect(effectiveTime({ created: iso(NOW - 5 * DAY), observedAt: iso(NOW - H) })).toBe(NOW - 5 * DAY);
    expect(effectiveTime({ created: iso(NOW + 3 * H), observedAt: iso(NOW - H) })).toBe(NOW - H); // a future date counts at import time
    expect(effectiveTime({ created: null, observedAt: iso(NOW - H) })).toBe(NOW - H);
    expect(effectiveTime({ created: "not a date", observedAt: iso(NOW - H) })).toBe(NOW - H);
    expect(effectiveTime({ created: null, observedAt: "" })).toBe(0);
  });
});

describe("buildDaily with the creation-date window", () => {
  const created = { created: true };
  it("2. posts created five days before the window, at version 1 and at version 3, observed inside it: neither is in the window, neither is a correction", () => {
    const old1 = post({ created: iso(NOW - 5 * DAY) });
    const old3 = post({ created: iso(NOW - 5 * DAY), version: 3 });
    const m = buildDaily([old1, old3, post({ created: iso(NOW - 3 * H) })], [], SINCE, NOW, undefined, undefined, created);
    expect(m.postCount).toBe(1);
    expect(m.mixed.map((p) => p.remoteId)).not.toContain(old1.remoteId);
    expect(m.corrections).toHaveLength(0);
    expect(buildDaily([old1, old3], [], SINCE, NOW).postCount).toBe(2); // the older rule (observedAt) still counts them: an edition made before the update keeps it
  });
  it("3. a post with no `created`, observed inside the window, is in it (the fallback)", () => {
    expect(buildDaily([post()], [], SINCE, NOW, undefined, undefined, created).postCount).toBe(1);
  });
  it("4b. `created` in the future with `observedAt` inside the window: in; `created` after `observedAt`: counted at `observedAt`", () => {
    const future = post({ created: iso(NOW + 5 * H), observedAt: iso(NOW - H) });
    const late = post({ created: iso(SINCE + H), observedAt: iso(SINCE - 2 * H) }); // observed before the window: effective time before it, however `created` reads
    expect(buildDaily([future], [], SINCE, NOW, undefined, undefined, created).postCount).toBe(1);
    expect(buildDaily([late], [], SINCE, NOW, undefined, undefined, created).postCount).toBe(0);
  });
});

describe("corrections follow the reader (G2)", () => {
  const seenAt = (t: number) => (): SeenVersion => ({ version: 2, firstSeenAt: t });
  it("4. a post read at version 1 and now at version 2 is a correction; a post never read and now at version 2 is not", () => {
    const read = post({ version: 2, readVersion: 1 });
    const unread = post({ version: 2 });
    const m = buildDaily([read, unread], [], SINCE, NOW);
    expect(m.corrections.map((c) => c.post.remoteId)).toEqual([read.remoteId]);
    expect(m.corrections[0]?.revised).toBe("revised to v2 (you read v1)");
  });
  it("4a. a post created ten days ago, read at version 1, whose version 2 this device first saw today: under today's corrections; on the next day's edition: not", () => {
    const p = post({ version: 2, readVersion: 1, created: iso(NOW - 10 * DAY), observedAt: iso(NOW - 10 * DAY + H) });
    const firstSeen = seenAt(NOW - H);
    const today = buildDaily([p], [], SINCE, NOW, undefined, SINCE + DAY, { created: true, versions: firstSeen }); // the edition's id is its cutoff: the window starts a day before it
    expect(today.corrections.map((c) => c.post.remoteId)).toEqual([p.remoteId]);
    expect(today.postCount).toBe(0); // not an ordinary post of the window
    const next = buildDaily([p], [], SINCE + DAY, NOW + DAY, undefined, SINCE + 2 * DAY, { created: true, versions: firstSeen });
    expect(next.corrections).toHaveLength(0);
  });
  it("a version this device has not noted (the map holds an older one, or none) is not dated: no correction", () => {
    const p = post({ version: 3, readVersion: 1 });
    expect(buildDaily([p], [], SINCE, NOW, undefined, undefined, { versions: seenAt(NOW - H) }).corrections).toHaveLength(0); // the map says version 2, the post is at 3
    expect(buildDaily([p], [], SINCE, NOW, undefined, undefined, { versions: () => undefined }).corrections).toHaveLength(0);
  });
  it("a withdrawn post is a retraction, never a correction", () => {
    const m = buildDaily([post({ version: 2, readVersion: 1, withdrawn: true })], [], SINCE, NOW);
    expect(m.corrections).toHaveLength(0);
    expect(m.retractions).toHaveLength(1);
  });
});

describe("the version map", () => {
  it("notes a post's highest version and when this device first saw it; the same version keeps its time; a higher one takes the new time; a lower one is ignored", () => {
    const p = post({ version: 1 });
    const a = noteVersions({}, [p], 1000);
    expect(a.map[p.remoteId]).toEqual({ version: 1, firstSeenAt: 1000 });
    expect(a.changed).toBe(true);
    const b = noteVersions(a.map, [p], 2000);
    expect(b.map[p.remoteId]).toEqual({ version: 1, firstSeenAt: 1000 });
    expect(b.changed).toBe(false);
    const c = noteVersions(b.map, [{ ...p, version: 2 }], 3000);
    expect(c.map[p.remoteId]).toEqual({ version: 2, firstSeenAt: 3000 });
    expect(noteVersions(c.map, [p], 4000).map[p.remoteId]).toEqual({ version: 2, firstSeenAt: 3000 });
  });
  it("drops what is not in the list any more once it is old, and nothing else", () => {
    const kept = post();
    const gone = post();
    const map = { [kept.remoteId]: { version: 1, firstSeenAt: 0 }, [gone.remoteId]: { version: 1, firstSeenAt: 0 }, recent: { version: 1, firstSeenAt: VERSION_KEEP_MS } };
    expect(Object.keys(pruneVersions(map, [kept], VERSION_KEEP_MS + 1)).sort()).toEqual([kept.remoteId, "recent"].sort());
  });
  it("is kept in its own file: read once, written only when it changed, and a damaged file is an empty map", async () => {
    let file: string | null = null;
    let writes = 0;
    const ports = { read: async (): Promise<unknown> => (file === null ? null : (JSON.parse(file) as unknown)), write: async (t: string): Promise<void> => void (writes++, (file = t)) };
    const p = post({ version: 2 });
    const vm = new VersionMap(ports, () => NOW);
    expect((await vm.note([p]))(p.remoteId)).toEqual({ version: 2, firstSeenAt: NOW });
    await vm.note([p]);
    expect(writes).toBe(1);
    expect((await new VersionMap(ports, () => NOW + 1000).note([]))(p.remoteId)).toEqual({ version: 2, firstSeenAt: NOW }); // a new session reads it back
    file = "{ not json";
    expect((await new VersionMap(ports, () => NOW + 2000).note([p]))(p.remoteId)).toEqual({ version: 2, firstSeenAt: NOW + 2000 });
  });
});

/** An in-memory edition store (the single-device path of Editions). */
function editions(now: () => number, seed: EditionRec[] = []) {
  let text: string | null = seed.length ? JSON.stringify({ v: 1, editions: seed }) : null;
  const ed = new Editions({ read: async () => (text === null ? null : (JSON.parse(text) as unknown)), write: async (t) => void (text = t), now, time: () => "07:00" });
  return { ed, stored: () => parseEditions(text === null ? null : (JSON.parse(text) as unknown)).editions };
}
const CUT = new Date(2030, 2, 12, 7).getTime(); // 2030-03-12 07:00 local (Europe/Berlin)
const NOW2 = CUT + 5 * 60_000;

describe("an edition carries the window rule it was made with (G3)", () => {
  const oldPost = (over: Partial<ReadingPost> = {}) => post({ created: iso(CUT - 5 * DAY), observedAt: iso(CUT - 2 * H), ...over });
  it("a new edition is made with the creation-date rule; the record keeps it", async () => {
    const { ed, stored } = editions(() => NOW2);
    const info = await ed.open([post({ created: iso(CUT - 3 * H), observedAt: iso(CUT - 2 * H) })]);
    expect(info.win).toBe(WINDOW_BY_CREATED);
    expect(stored()[0]?.win).toBe(WINDOW_BY_CREATED);
  });
  it("2. in a new edition a post created five days before the window is not in it and is not placed anywhere", async () => {
    const { ed, stored } = editions(() => NOW2);
    const old = oldPost();
    const ok = post({ created: iso(CUT - 3 * H), observedAt: iso(CUT - 2 * H) });
    const info = await ed.open([old, ok]);
    expect(info.grouped.mixed.map((p) => p.remoteId)).toEqual([ok.remoteId]);
    expect(stored()[0]?.mixed).toEqual([ok.remoteId]);
  });
  it("4c. an edition recorded before the update (no rule) keeps its members and draws them, new ones joining by the older rule", async () => {
    const old = oldPost();
    const before: EditionRec = { id: CUT, createdAt: CUT + 60_000, n: 1, stories: [], mixed: [old.remoteId], seen: { [old.remoteId]: CUT } };
    const { ed } = editions(() => NOW2, [before]);
    const info = await ed.open([old, oldPost()]);
    expect(info.win).toBeUndefined();
    expect(info.grouped.mixed).toHaveLength(2);
  });
  it("4c. in a new edition a recorded single from another device with an effective time before the window is not drawn; a recorded story with saved text is, whatever its members' dates", async () => {
    const a = oldPost({ text: "Harbour lantern tide festival planned on the quay tonight." });
    const b = oldPost({ text: "Lantern reply about the quay tide.", isReply: true, stubTarget: { origin: "https://one.example.com/", id: a.remoteId } });
    const lone = oldPost();
    const rec: EditionRec = { id: CUT, createdAt: CUT + 60_000, n: 2, win: WINDOW_BY_CREATED, stories: [{ id: "s1", posts: [a.remoteId, b.remoteId], textKey: "k1", textPosts: [a.remoteId, b.remoteId] }], mixed: [lone.remoteId], seen: {} };
    const { ed } = editions(() => NOW2, [rec]);
    const info = await ed.open([a, b, lone]);
    expect(info.grouped.clusters.map((c) => c.id)).toEqual(["s1"]);
    expect(info.grouped.clusters[0]?.posts).toHaveLength(2);
    expect(info.grouped.mixed.map((p) => p.remoteId)).not.toContain(lone.remoteId);
  });
  it("the rule travels with the edition to another device (a device on an older build leaves it alone)", async () => {
    const prov = provider();
    const da = new DataJson();
    const db = new DataJson();
    const a = device("devAaaa", "A", prov, T0, { data: da });
    const b = device("devBbbb", "B", prov, T0 + 3600_000, { data: db });
    const w = world();
    const ia = await a.editions.open(w.items);
    expect(ia.win).toBe(WINDOW_BY_CREATED);
    db.arrive(da, "devAaaa");
    expect((await b.editions.open(w.items)).win).toBe(WINDOW_BY_CREATED);
    expect((await b.editions.current())?.win).toBe(WINDOW_BY_CREATED);
    expect(mkPost).toBeDefined();
    expect(keyOf("devAaaa")).toBeDefined();
  });
});
