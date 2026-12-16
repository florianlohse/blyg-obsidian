// Reader sync phase 4: the edition's subscription table (`subs/<device>`), so a device that does not hold a post can fetch it by id.
import { describe, expect, it } from "vitest";
import type { EditionRec } from "../../src/digest/edition";
import { missingRefs, withSubs } from "../../src/digest/editionHost";
import { applyChange, emptyState, joinStates, projectEdition } from "../../src/digest/sync/state";
import { fromTable, toTable } from "../../src/digest/sync/subs";
import { buildPayload, trimState } from "../../src/digest/sync/dataKey";
import type { ReadingPost } from "../../src/studio/reading";

const SUB_A = "76ba6axpsq19ww8exy9kj32k60";
const SUB_B = "8fq2m1c0v7t5n3zk4w9r6y1xhd";
const rec = (over: Partial<EditionRec> = {}): EditionRec => ({ id: 7, createdAt: 1, n: 1, stories: [], mixed: ["p1", "p2", "p3"], seen: { p1: 1, p2: 1, p3: 1 }, ...over });
const post = (id: string, sub: string): ReadingPost => ({ subscriptionId: sub, remoteId: id }) as ReadingPost;

describe("the table", () => {
  it("writes each subscription id once and reads back what it wrote", () => {
    const t = toTable({ p1: SUB_A, p2: SUB_A, p3: SUB_B });
    expect(t.s).toEqual([SUB_A, SUB_B].sort());
    expect(fromTable(t)).toEqual({ p1: SUB_A, p2: SUB_A, p3: SUB_B });
  });
  it("reads a damaged table as far as it can and never throws", () => {
    expect(fromTable(null)).toEqual({});
    expect(fromTable({ s: [SUB_A, 5, "bad id!"], m: { a: 0, b: 1, c: 2, d: 9, e: "0" } })).toEqual({ a: SUB_A });
  });
});

describe("withSubs and missingRefs", () => {
  it("records the subscription of held posts the edition names, and nothing twice", () => {
    const r = withSubs(rec(), [post("p1", SUB_A), post("p9", SUB_A)]); // p9 is not in the edition
    expect(r.subs).toEqual({ p1: SUB_A });
    expect(withSubs(r, [post("p1", SUB_A)])).toBe(r);
  });
  it("names the missing posts whose subscription is known", () => {
    const r = rec({ subs: { p1: SUB_A, p2: SUB_B } });
    expect(missingRefs(r, new Set(["p1"]))).toEqual([{ id: "p2", sub: SUB_B }]); // p3 is missing but unknown: the list re-read still covers it
  });
});

describe("through the synced state", () => {
  it("a device writes its own table; another device reads the union of both", () => {
    const a = emptyState(7, "dev-a", "A", 1);
    expect(applyChange(a, null, rec({ subs: { p1: SUB_A, p2: SUB_A } }), 1)).toBe(true);
    expect(Object.keys(a.regs).filter((k) => k.startsWith("subs/"))).toEqual(["subs/dev-a"]);
    // device B adopted the edition, holds p3 only, and learns p1 and p2 from A's table
    const b = emptyState(7, "dev-b", "B", 2);
    const seenByB = projectEdition(joinStates([a, b]) ?? a) as EditionRec;
    expect(seenByB.subs).toEqual({ p1: SUB_A, p2: SUB_A });
    expect(applyChange(b, seenByB, { ...seenByB, subs: { ...seenByB.subs, p3: SUB_B } }, 3)).toBe(true);
    expect(fromTable(b.regs["subs/dev-b"]?.v)).toEqual({ p3: SUB_B }); // B writes only what no table said yet
    const all = projectEdition(joinStates([b, a]) ?? a) as EditionRec;
    expect(all.subs).toEqual({ p1: SUB_A, p2: SUB_A, p3: SUB_B });
    expect(projectEdition(joinStates([a, b]) ?? a)?.subs).toEqual(all.subs); // the join does not depend on the order
  });
  it("writes nothing when nothing is new", () => {
    const a = emptyState(7, "dev-a", "A", 1);
    const r = rec({ subs: { p1: SUB_A } });
    applyChange(a, null, r, 1);
    const base = projectEdition(a) as EditionRec;
    expect(applyChange(a, base, { ...base, subs: { p1: SUB_A } }, 2)).toBe(false);
  });
});

describe("the key", () => {
  const ids = Array.from({ length: 200 }, (_, i) => `0${(i * 7919 + 100000).toString(36).padStart(5, "0")}k8m3q1w9x2c4v6b8n0z5r7t1y3`.slice(0, 26));
  const big = (withSubs: boolean): ReturnType<typeof emptyState> => {
    const s = emptyState(7, "dev-a", "A", 1);
    applyChange(s, null, rec({ mixed: ids, seen: Object.fromEntries(ids.map((id) => [id, 1])), ...(withSubs ? { subs: Object.fromEntries(ids.map((id, i) => [id, [SUB_A, SUB_B, "c" + SUB_A.slice(1), "d" + SUB_B.slice(1), "e" + SUB_A.slice(1)][i % 5] as string])) } : {}) }), 1);
    return s;
  };
  it("costs a few bytes per post (200 posts, 5 blygs), and is the first thing given up under the cap", () => {
    const without = JSON.stringify(big(false)).length;
    const withTable = JSON.stringify(big(true)).length;
    const per = (withTable - without) / ids.length;
    expect(per).toBeLessThan(40);
    expect(per).toBeGreaterThan(10);
    const s = big(true);
    expect(Object.keys(trimState(s, "lines").regs).some((k) => k.startsWith("subs/"))).toBe(true);
    expect(Object.keys(trimState(s, "placement").regs).some((k) => k.startsWith("subs/"))).toBe(false);
    // a cap that fits the edition without the table but not with it: written without it, and the trim says where
    const cap = JSON.stringify(big(false)).length + 2000;
    expect(buildPayload([s], "dev-a", {}, cap)?.trim).toBe("placement");
  });
});

describe("Editions.open with the synced store", () => {
  it("records the subscriptions of the posts it holds and names the missing ones it can fetch", async () => {
    const { Editions } = await import("../../src/digest/editionHost");
    const { parseEditions } = await import("../../src/digest/edition");
    let stored: unknown = null;
    const NOW = Date.parse("2030-03-10T12:00:00Z");
    const when = new Date(NOW - 3600_000).toISOString();
    const mk = (id: string, sub: string): ReadingPost => ({ subscriptionId: sub, subscriptionTitle: "B", origin: null, remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: when, created: when, isReply: false, stubTarget: null, contentHtml: `<p>${id} about something wholly different from the rest</p>`, contentMd: "", authorName: null, authorUrl: null, sourceUrl: null });
    const ed = new Editions({ read: async () => null, write: async () => undefined, now: () => NOW, time: () => "06:00", sync: { load: async () => (stored as ReturnType<typeof parseEditions> | null) ?? parseEditions(null), save: async (s) => void (stored = JSON.parse(JSON.stringify(s))) } });
    const first = await ed.open([mk("a".padEnd(26, "a"), SUB_A), mk("b".padEnd(26, "b"), SUB_B)]);
    expect(first.missingRefs).toBeUndefined();
    // the record the sync store would hand on carries the table; a device without b sees it as missing, with where to fetch it
    const rec = (await ed.current()) as EditionRec;
    expect(rec.subs).toEqual({ ["a".padEnd(26, "a")]: SUB_A, ["b".padEnd(26, "b")]: SUB_B });
    const second = await ed.open([mk("a".padEnd(26, "a"), SUB_A)]);
    expect(second.missingRefs).toEqual([{ id: "b".padEnd(26, "b"), sub: SUB_B }]);
  });
});
