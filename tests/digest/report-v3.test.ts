import { describe, expect, it } from "vitest";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import { postFactsOf, shortHash, undrawnStories } from "../../src/digest/reportFacts";
import type { ReadingPost } from "../../src/studio/reading";

// Report v3 (increment 3a): measurements that answer "where do the posts of the window come from and how old are they", as counts and short hashes only.
// The fixture is invented: window 2030-03-09 07:00Z to 2030-03-10 12:00Z.
const T = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;
const post = (id: string, blyg: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: blyg, subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: id.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(T - H).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>Secret text ${id}</p>`, contentMd: "", authorName: "Ann Author", authorUrl: null, sourceUrl: null, ...over,
});
const at = (t: number): string => new Date(t).toISOString();
/** Eleven posts: A burst of six within 50 minutes (v1); B: a v2 read at v1 created 50 h ago, a v3 never read created 30 h ago, one with no created, one created in the future, one v1 created 5 days ago. */
const fixture = (): ReadingPost[] => [
  ...Array.from({ length: 6 }, (_, i) => post(`a${i}`, "sub-a", { created: at(T - 5 * H + i * 600_000) })),
  post("b7", "sub-b", { version: 2, readVersion: 1, created: at(T - 50 * H), observedAt: at(T - 2 * H) }),
  post("b8", "sub-b", { version: 3, readVersion: null, created: at(T - 30 * H) }),
  post("b9", "sub-b"),
  post("b10", "sub-b", { created: at(T + H) }),
  post("b11", "sub-b", { created: at(T - 120 * H) }),
];
const SINCE = T - 29 * H;

describe("postFactsOf: the v3 measurements", () => {
  const f = postFactsOf(fixture(), SINCE, T);
  it("counts posts per creation day for the last four days (UTC, ending on the window's last day), older ones, missing ones and ones created after they were observed", () => {
    expect(f.createdDays).toEqual([{ day: "2030-03-07", n: 0 }, { day: "2030-03-08", n: 1 }, { day: "2030-03-09", n: 1 }, { day: "2030-03-10", n: 7 }]);
    expect(f.createdOlder).toBe(1);
    expect(f.createdMissing).toBe(1);
    expect(f.createdAfterObserved).toBe(1);
  });
  it("counts the window's posts per blyg hash, sorted by hash", () => {
    expect(f.perBlyg).toEqual([{ blyg: shortHash("sub-a"), n: 6 }, { blyg: shortHash("sub-b"), n: 5 }].sort((x, y) => (x.blyg < y.blyg ? -1 : 1)));
  });
  it("finds the largest number one blyg created within one hour and within one day, and which blyg", () => {
    expect(f.burst).toEqual({ hour: { blyg: shortHash("sub-a"), n: 6 }, day: { blyg: shortHash("sub-a"), n: 6 } });
  });
  it("counts correction candidates (read at an earlier version) apart from unread posts at version 2 or more", () => {
    expect(f.correctionCandidates).toBe(1);
    expect(f.unreadV2Plus).toBe(1);
  });
  it("buckets the gap observedAt minus created, for version 1 and for version 2 or more (posts with no created, and created after observed, are not in a bucket)", () => {
    expect(f.gaps.v1).toEqual({ lt1h: 0, lt1d: 6, lt2d: 0, ge2d: 1 });
    expect(f.gaps.v2plus).toEqual({ lt1h: 0, lt1d: 0, lt2d: 1, ge2d: 1 });
  });
  it("keeps the older facts", () => {
    expect(f.inWindow).toBe(11);
    expect(f.v1).toBe(9);
  });
  it("an empty window gives zero counts and no blyg for the bursts", () => {
    const e = postFactsOf([], SINCE, T);
    expect(e.burst).toEqual({ hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } });
    expect(e.createdDays.map((d) => d.n)).toEqual([0, 0, 0, 0]);
  });
});

describe("undrawnStories: recorded stories the page does not draw", () => {
  it("splits them into no member held and some member held", () => {
    const rec = [{ id: "s1", posts: ["a", "b"] }, { id: "s2", posts: ["c", "d"] }, { id: "s3", posts: ["e"] }, { id: "s4", posts: ["f", "g"] }];
    expect(undrawnStories(rec, new Set(["s1"]), new Set(["a", "b", "c", "f", "g"]))).toEqual({ noMemberHeld: 1, someMemberHeld: 2 });
  });
});

const page = (posts: PageFacts["posts"]): PageFacts => ({
  listPosts: 4, refreshed: true, since: SINCE, until: T, postCount: 4, added: 0, singles: 0, letters: 0, corrections: 0, retractions: 0, checking: false, viewingEarlier: false, aiOn: true,
  stories: [{ id: "s1", held: 2, heldIds: ["m1", "m2"], fresh: 0, written: true, headline: "Headline one", section: "" }], sections: null, list: { ids: ["m1", "m2", "m3"], count: 3, cap: 200, oldestObservedAt: T - 10 * H, savedAt: T - H, bytes: 1000 },
  drawnLines: [], sync: { changeSeen: null, painted: T, paintedFrom: T }, posts,
});
const host = (): HostFacts => ({
  version: "1.0.0", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "api.example.com" }, consentAt: null, key: { bytes: 1000, cap: 200_000 },
  record: { id: T - 5 * H, createdAt: T - 5 * H, singles: 0, singlesSectioned: 0, singlesLined: 0, singleIds: [], linedIds: [], groups: [], order: [], stories: [{ id: "s1", posts: ["m1", "m2"], textKey: "k1" }, { id: "s2", posts: ["m3", "m9"], textKey: "k2" }, { id: "s3", posts: ["m8"] }] },
  runs: [],
});
const block = (t: string): string => t.slice(t.indexOf("Machine block"));

describe("the report carries the v3 facts", () => {
  const facts = postFactsOf(fixture(), SINCE, T);
  const text = digestReport(page(facts), host(), T);
  it("prints them in the machine block as key=value lines, in a stable order", () => {
    const b = block(text);
    for (const l of [
      "facts: created_day_2030-03-07=0", "facts: created_day_2030-03-08=1", "facts: created_day_2030-03-09=1", "facts: created_day_2030-03-10=7",
      "facts: created_older=1", "facts: created_missing=1", "facts: created_after_observed=1",
      `facts: window_blyg_${shortHash("sub-a")}=6`, `facts: window_blyg_${shortHash("sub-b")}=5`,
      `facts: burst_hour_max=6 blyg=${shortHash("sub-a")}`, `facts: burst_day_max=6 blyg=${shortHash("sub-a")}`,
      "facts: record_undrawn_no_member_held=1", "facts: record_undrawn_some_member_held=1",
      "facts: correction_candidates=1", "facts: unread_v2_plus=1",
      "facts: observed_gap_v1 lt1h=0 lt1d=6 lt2d=0 ge2d=1", "facts: observed_gap_v2plus lt1h=0 lt1d=0 lt2d=1 ge2d=1",
    ]) expect(b).toContain(l);
    expect(b.indexOf("facts: created_day_2030-03-07")).toBeLessThan(b.indexOf("facts: record_undrawn_no_member_held"));
  });
  it("two reports of the same state are byte-identical in the machine block, apart from the clock", () => {
    expect(block(digestReport(page(postFactsOf(fixture(), SINCE, T)), host(), T + 90 * 60_000))).toBe(block(text));
  });
  it("carries neither an author name, nor post text, nor a subscription id, nor an origin", () => {
    for (const secret of ["Ann Author", "Secret text", "sub-a", "sub-b", "one.example.com"]) expect(text).not.toContain(secret);
  });
  it("the readable report has a short measurement section too", () => {
    expect(text).toContain("Where the window's posts come from");
    expect(text).toMatch(/created per day .*2030-03-10 7/);
  });
});
