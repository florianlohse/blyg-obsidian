import { describe, expect, it } from "vitest";
import { checkWhy, drawnWhereOf, leftOutOf, liveFacts, whyNotLive } from "../../src/digest/checkWhy";
import { digestReport, type HostFacts, type PageFacts, type RecordFacts } from "../../src/digest/report";
import type { Section } from "../../src/digest/sections";
import type { ReadingPost } from "../../src/studio/reading";

// When I1-lines or I3-groups fail, the report says why for each id: what the record holds for it (section, line, group) and where the page drew it. Invented fixtures; ids only.
const id = (k: string): string => k.padEnd(26, "x");
const rec = (over: Partial<RecordFacts> = {}): RecordFacts => ({
  id: 1000, createdAt: 1000, stories: [], singles: 6, singlesSectioned: 5, singlesLined: 6, singleIds: ["a", "b", "c", "d", "e", "f"].map(id), linedIds: ["a", "b", "c", "d", "e", "f"].map(id),
  groups: [], order: ["Garden", "Town"], sectionOf: {}, groupOf: {}, ...over,
});
const page = (over: Partial<PageFacts> = {}): PageFacts => ({ drawnLines: [], drawnWhere: {}, sections: [], list: { ids: ["a", "b", "c", "d", "e", "f"].map(id), count: 6, cap: 200, oldestObservedAt: 0, savedAt: 0, bytes: 1 }, ...over } as unknown as PageFacts);

describe("checkWhy", () => {
  it("says nothing when the checks are fine", () => {
    const r = rec({ sectionOf: Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((k) => [id(k), "Garden"])) });
    expect(checkWhy(page({ drawnLines: r.linedIds, drawnWhere: Object.fromEntries(r.linedIds.map((x) => [x, "section:Garden"])) }), r)).toEqual([]);
  });
  it("a post with a line but no section in the record: says so, and where the page drew it", () => {
    const r = rec({ sectionOf: Object.fromEntries(["a", "b", "c", "d", "e"].map((k) => [id(k), "Garden"])) });
    const drawn = r.linedIds.filter((x) => x !== id("f"));
    const why = checkWhy(page({ drawnLines: drawn, drawnWhere: { ...Object.fromEntries(drawn.map((x) => [x, "section:Garden"])), [id("f")]: "mixed" } }), r);
    expect(why).toEqual([`line-missing ${id("f")}: record_section=none record_group=none drawn_as=mixed`]);
  });
  it("a post with a section and a group that the page did not draw with its line: names the section and the group", () => {
    const r = rec({ sectionOf: Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((k) => [id(k), "Garden"])), groupOf: { [id("f")]: "g1" } });
    const why = checkWhy(page({ drawnLines: r.linedIds.filter((x) => x !== id("f")), drawnWhere: {} }), r);
    expect(why).toEqual([`line-missing ${id("f")}: record_section=Garden record_group=g1 drawn_as=nowhere`]);
  });
  it("a recorded group whose members are all held but not drawn: how its members are spread over sections and lines", () => {
    const members = ["a", "b", "c", "d"].map(id);
    const r = rec({
      groups: [{ id: "g1", posts: members }],
      sectionOf: { [id("a")]: "Garden", [id("b")]: "Garden", [id("c")]: "Town", [id("d")]: "Town" },
      groupOf: Object.fromEntries(members.map((m) => [m, "g1"])),
    });
    const sections = [{ name: "Garden", groupIds: [] }, { name: "Town", groupIds: [] }] as unknown as PageFacts["sections"];
    const why = checkWhy(page({ sections, drawnLines: r.linedIds, drawnWhere: { [id("a")]: "section:Garden", [id("b")]: "section:Garden", [id("c")]: "section:Town", [id("d")]: "section:Town" } }), r);
    expect(why).toEqual(["group-not-drawn g1: members=4 held=4 record_sections=Garden:2,Town:2 lines=4 drawn_members=4"]);
  });
  it("a group that is drawn, or not wholly held, is not reported", () => {
    const members = ["a", "b", "c"].map(id);
    const r = rec({ groups: [{ id: "g1", posts: members }], sectionOf: Object.fromEntries(members.map((m) => [m, "Garden"])), groupOf: Object.fromEntries(members.map((m) => [m, "g1"])) });
    expect(checkWhy(page({ sections: [{ name: "Garden", groupIds: ["g1"] }] as unknown as PageFacts["sections"], drawnLines: r.linedIds }), r)).toEqual([]);
    const partial = page({ sections: [], drawnLines: r.linedIds, list: { ids: [id("a"), id("b")], count: 2, cap: 200, oldestObservedAt: 0, savedAt: 0, bytes: 1 } });
    expect(checkWhy(partial, r)).toEqual([]);
  });
  it("lists at most a few ids and counts the rest", () => {
    const ids = Array.from({ length: 12 }, (_, i) => id(`p${i}`));
    const r = rec({ singleIds: ids, linedIds: ids, sectionOf: {} });
    const why = checkWhy(page({ drawnLines: [], list: { ids, count: 12, cap: 200, oldestObservedAt: 0, savedAt: 0, bytes: 1 } }), r);
    expect(why.filter((l) => l.startsWith("line-missing"))).toHaveLength(8);
    expect(why.at(-1)).toBe("… and 4 more");
  });
  it("without a record there is nothing to explain", () => expect(checkWhy(page(), null)).toEqual([]));
});

describe("drawnWhereOf", () => {
  const post = (k: string): ReadingPost => ({ remoteId: id(k) } as ReadingPost);
  it("says where each post was drawn: in a section, in a section's group, in the Mixed bag, in a story", () => {
    const sections: Section[] = [{ name: "Garden", ids: [0], posts: [id("a"), id("b"), id("c"), id("d")], groups: [{ id: "g1", posts: [id("a"), id("b"), id("c")], line: "" }] }];
    const where = drawnWhereOf(sections, [post("m")], [{ id: "s1", posts: [post("x"), post("y")] }]);
    expect(where).toMatchObject({ [id("a")]: "group:g1", [id("c")]: "group:g1", [id("d")]: "section:Garden", [id("m")]: "mixed", [id("x")]: "story:s1" });
  });
  it("a plain page (no sections) draws singles in the Mixed bag", () => expect(drawnWhereOf(null, [post("m")], [])).toEqual({ [id("m")]: "mixed" }));
});

const baseFacts = (): PageFacts => (({
    listPosts: 6, refreshed: true, since: 0, until: 1, postCount: 6, added: 0, stories: [], singles: 6, letters: 0, corrections: 0, retractions: 0, sections: [{ name: "Garden", stories: 0, singles: 5, withLine: 5, groups: 0, groupIds: [] }],
    checking: false, viewingEarlier: false, aiOn: true, list: { ids: ["a", "b", "c", "d", "e", "f"].map(id), count: 6, cap: 200, oldestObservedAt: null, savedAt: null, bytes: 1 }, drawnLines: ["a", "b", "c", "d", "e"].map(id), drawnWhere: {},
    sync: { changeSeen: null, painted: null, paintedFrom: null }, posts: { inWindow: 0, v1: 0, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [], createdDays: [], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } },
  }));

describe("the report", () => {
  const host = { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, runs: [], key: { bytes: 1, cap: 2 } } as unknown as HostFacts;
  const base = (): PageFacts => (({
    listPosts: 6, refreshed: true, since: 0, until: 1, postCount: 6, added: 0, stories: [], singles: 6, letters: 0, corrections: 0, retractions: 0, sections: [{ name: "Garden", stories: 0, singles: 5, withLine: 5, groups: 0, groupIds: [] }],
    checking: false, viewingEarlier: false, aiOn: true, list: { ids: ["a", "b", "c", "d", "e", "f"].map(id), count: 6, cap: 200, oldestObservedAt: null, savedAt: null, bytes: 1 }, drawnLines: ["a", "b", "c", "d", "e"].map(id), drawnWhere: { [id("f")]: "mixed" },
    sync: { changeSeen: null, painted: null, paintedFrom: null }, posts: { inWindow: 0, v1: 0, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [], createdDays: [], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } },
  }));
  it("prints a 'Why' block and 'why' facts only when a check fails", () => {
    const r = rec({ sectionOf: Object.fromEntries(["a", "b", "c", "d", "e"].map((k) => [id(k), "Garden"])) });
    const text = digestReport(base(), { ...host, record: r }, 5000);
    expect(text).toContain("Why the failing checks fail (ids and sections only)");
    expect(text).toContain(`line-missing ${id("f")}: record_section=none record_group=none drawn_as=mixed`);
    expect(text).toContain(`why line-missing ${id("f")}: record_section=none record_group=none drawn_as=mixed`); // also in the machine block
    const ok = digestReport({ ...base(), drawnLines: r.linedIds }, { ...host, record: r }, 5000);
    expect(ok).not.toContain("Why the failing checks fail");
    expect(ok).not.toContain("why line-missing");
  });
});

describe("whyNotLive", () => {
  const since = Date.parse("2030-03-09T07:00:00Z");
  const until = Date.parse("2030-03-10T12:00:00Z");
  const p = (over: Partial<ReadingPost>): ReadingPost => ({ subscriptionId: "s1", withdrawn: false, observedAt: "2030-03-10T08:00:00Z", created: "2030-03-10T07:00:00Z", ...over } as ReadingPost);
  it("names why the page does not count a held post, in the order the page decides", () => {
    expect(whyNotLive(p({}), since, until, true)).toBeNull(); // live
    expect(whyNotLive(p({ own: true }), since, until, true)).toBeNull(); // the owner's own posts take part (#424)
    expect(whyNotLive(p({ own: true, subscriptionId: "" }), since, until, true)).toBeNull();
    expect(whyNotLive(p({ subscriptionId: "" }), since, until, true)).toBe("no-subscription");
    expect(whyNotLive(p({ withdrawn: true }), since, until, true)).toBe("withdrawn");
    expect(whyNotLive(p({ created: "2030-03-05T07:00:00Z" }), since, until, true)).toBe("before-window");
    expect(whyNotLive(p({ observedAt: "2030-03-11T07:00:00Z", created: null }), since, until, true)).toBe("after-window");
    // the older rule: by when it was first seen, whatever its creation date
    expect(whyNotLive(p({ created: "2030-03-05T07:00:00Z" }), since, until, false)).toBeNull();
    expect(whyNotLive(p({ observedAt: "2030-03-08T07:00:00Z", created: null }), since, until, false)).toBe("before-window");
  });
});

describe("leftOutOf and the report's observation", () => {
  it("lists the recorded single posts the page leaves out, with the reason and what the record holds", () => {
    const r = rec({ sectionOf: { [id("a")]: "Garden" }, groupOf: { [id("a")]: "g1" } });
    const out = leftOutOf({ ...(page() as object), notLive: { [id("a")]: "before-window", [id("zz")]: "own" } }, r);
    expect(out).toEqual([{ id: id("a"), reason: "before-window", section: "Garden", group: "g1" }]); // only recorded singles
  });
  it("the report names them (an observation, not a failure) and counts them by reason in the machine block", () => {
    const r = rec({ sectionOf: Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((k) => [id(k), "Garden"])) });
    const host = { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, runs: [], key: { bytes: 1, cap: 2 }, record: r } as unknown as HostFacts;
    const f = { ...baseFacts(), liveIds: ["a", "b", "c", "d", "e"].map(id), notLive: { [id("f")]: "before-window" }, drawnLines: ["a", "b", "c", "d", "e"].map(id) } as PageFacts;
    const text = digestReport(f, host, 5000);
    expect(text).not.toContain("Why the failing checks fail"); // nothing fails
    expect(text).toContain("Recorded posts the page leaves out (observation)");
    expect(text).toContain(`${id("f")}: before-window record_section=Garden record_group=none`);
    expect(text).toContain("facts: record_left_out=1");
    expect(text).toContain("facts: record_left_out_before-window=1");
  });
});

describe("liveFacts", () => {
  it("splits the held posts into the ones the page counts and the ones it leaves out, with the reason", () => {
    const since = Date.parse("2030-03-09T07:00:00Z");
    const until = Date.parse("2030-03-10T12:00:00Z");
    const mk = (k: string, over: Partial<ReadingPost>): ReadingPost => ({ remoteId: id(k), subscriptionId: "s1", withdrawn: false, observedAt: "2030-03-10T08:00:00Z", created: "2030-03-10T07:00:00Z", ...over } as ReadingPost);
    const f = liveFacts([mk("a", {}), mk("b", { created: "2030-03-01T00:00:00Z" }), mk("c", { withdrawn: true }), mk("d", { own: true })], since, until, true);
    expect(f.liveIds).toEqual([id("a"), id("d")]);
    expect(f.notLive).toEqual({ [id("b")]: "before-window", [id("c")]: "withdrawn" });
  });
});
