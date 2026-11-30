import { describe, expect, it } from "vitest";
import { digestChecks, type CheckLine } from "../../src/digest/checks";
import type { HostFacts, ListFacts, PageFacts, RecordFacts, RecordStory, ReportStory } from "../../src/digest/report";

// The invariant checks of the report (the same pure function the phone runs): ids and counts only. Fixtures use invented ids.
const T = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;

const ids = (n: number, p: string): string[] => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const recStory = (i: number, text = true): RecordStory => ({ id: `s${i}`, posts: [`m${i}a`, `m${i}b`], ...(text ? { textKey: `key${i}`, textPosts: [`m${i}a`, `m${i}b`] } : {}) });
const pageStory = (i: number, over: Partial<ReportStory> = {}): ReportStory => ({ id: `s${i}`, held: 2, heldIds: [`m${i}a`, `m${i}b`], fresh: 0, written: true, headline: `Headline ${i}`, section: "", ...over });

const list = (held: readonly string[], over: Partial<ListFacts> = {}): ListFacts => ({ ids: held, count: held.length, cap: 200, oldestObservedAt: T - 10 * H, savedAt: T - H, bytes: 1000, ...over });
const record = (stories: RecordStory[], over: Partial<RecordFacts> = {}): RecordFacts => ({ id: T - 5 * H, createdAt: T - 5 * H, stories, singles: 0, singlesSectioned: 0, singlesLined: 0, singleIds: [], linedIds: [], groups: [], order: ["Garden", "Other"], ...over });
const page = (stories: ReportStory[], l: ListFacts | null, over: Partial<PageFacts> = {}): PageFacts => ({
  listPosts: l?.count ?? null, refreshed: true, since: T - 29 * H, until: T, postCount: 10, added: 0, singles: 0, letters: 0, corrections: 0, retractions: 0, checking: false, viewingEarlier: false, aiOn: true,
  stories, sections: null, list: l, drawnLines: [], sync: { changeSeen: null, painted: T }, posts: { inWindow: 10, v1: 10, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [] }, ...over,
});
const host = (rec: RecordFacts | null, over: Partial<HostFacts> = {}): HostFacts => ({
  version: "1.0.0", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "api.example.com" }, consentAt: null, record: rec, runs: [], key: { bytes: 1000, cap: 200_000 }, ...over,
});
const run = (p: PageFacts, rec: RecordFacts | null, l: ListFacts | null, h: HostFacts = host(rec)): Map<string, CheckLine> => new Map(digestChecks(p, rec, l, h).map((c) => [c.id, c]));

describe("digestChecks", () => {
  it("1. sixteen written stories, fifteen drawn: I1-cap fails with the one id that is not drawn", () => {
    const stories = Array.from({ length: 16 }, (_, i) => i + 1);
    const l = list(stories.flatMap((i) => [`m${i}a`, `m${i}b`]));
    const c = run(page(stories.slice(0, 15).map((i) => pageStory(i)), l), record(stories.map((i) => recStory(i))), l);
    expect(c.get("I1-cap")).toMatchObject({ verdict: "fail" });
    expect(c.get("I1-cap")?.detail).toBe("beyond=1 ids=s16");
    expect(c.get("I1-held")?.verdict).toBe("ok");
  });

  it("2. a recorded story with text and a held member is drawn with its text, and a held single keeps its line: I1-held and I1-lines are ok", () => {
    const l = list(["m1a", "m1b", "x1"]);
    const rec = record([recStory(1)], { singleIds: ["x1"], linedIds: ["x1"], singlesLined: 1 });
    const c = run(page([pageStory(1)], l, { drawnLines: ["x1"] }), rec, l);
    expect(c.get("I1-held")).toMatchObject({ verdict: "ok", detail: "checked=1 bad=0" });
    expect(c.get("I1-lines")).toMatchObject({ verdict: "ok", detail: "checked=1 missing=0" });
  });

  it("2b. a story drawn as the plain fallback, or a held single drawn without its line, fails", () => {
    const l = list(["m1a", "x1"]);
    const rec = record([recStory(1)], { singleIds: ["x1"], linedIds: ["x1"] });
    const c = run(page([pageStory(1, { written: false, held: 1, heldIds: ["m1a"] })], l), rec, l);
    expect(c.get("I1-held")).toMatchObject({ verdict: "fail", detail: "checked=1 bad=1 ids=s1" });
    expect(c.get("I1-lines")).toMatchObject({ verdict: "fail", detail: "checked=1 missing=1 ids=x1" });
  });

  it("3. a record holding three posts that are not in the list: I5-inputs fails with 3", () => {
    const l = list(["m1a", "m1b"]);
    const rec = record([recStory(1), { id: "s2", posts: ["g1", "g2", "g3"] }]);
    const c = run(page([pageStory(1)], l), rec, l);
    expect(c.get("I5-inputs")?.verdict).toBe("fail");
    expect(c.get("I5-inputs")?.detail).toMatch(/^missing=3 first=g1,g2,g3 /);
    expect(c.get("I5-inputs")?.detail).toContain("list=2/200 at_cap=no");
  });

  it("3b. nothing missing: I5-inputs is ok; at the cap and the oldest post newer than the edition's start are told", () => {
    const l = list(ids(200, "q"), { oldestObservedAt: T - 20 * H });
    const rec = record([{ id: "s1", posts: ["q1", "q2"] }]);
    const c = run(page([], l), rec, l);
    expect(c.get("I5-inputs")?.verdict).toBe("ok");
    expect(c.get("I5-inputs")?.detail).toContain("at_cap=yes");
    expect(c.get("I5-inputs")?.detail).toContain("oldest_minus_since_h=9"); // since is 29 h back, the oldest post 20 h
  });

  it("4. a joined change seen after the last paint: I6-sync fails; painted after it: ok", () => {
    const l = list([]);
    expect(run(page([], l, { sync: { changeSeen: T - 1000, painted: T - 5000 } }), null, l).get("I6-sync")?.verdict).toBe("fail");
    expect(run(page([], l, { sync: { changeSeen: T - 5000, painted: T - 1000 } }), null, l).get("I6-sync")?.verdict).toBe("ok");
    expect(run(page([], l, { sync: { changeSeen: null, painted: T } }), null, l).get("I6-sync")?.verdict).toBe("ok");
  });

  it("I4-vocab: drawn sections must be in the record's order and at most seven", () => {
    const l = list([]);
    const sec = (name: string) => ({ name, stories: 0, singles: 1, withLine: 0, groups: 0, groupIds: [] });
    const rec = record([], { order: ["Garden", "Other"] });
    expect(run(page([], l, { sections: [sec("Garden")] }), rec, l).get("I4-vocab")).toMatchObject({ verdict: "ok" });
    expect(run(page([], l, { sections: [sec("Garden"), sec("Stray")] }), rec, l).get("I4-vocab")).toMatchObject({ verdict: "fail", detail: "drawn=2 limit=7 outside=1" });
    const many = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(run(page([], l, { sections: many.map(sec) }), record([], { order: many }), l).get("I4-vocab")?.verdict).toBe("fail");
    expect(run(page([], l, { sections: null }), rec, l).get("I4-vocab")?.verdict).toBe("n/a");
  });

  it("I3-groups and W-runs are observations (n/a) with counts", () => {
    const l = list(["x1", "x2"]);
    const rec = record([], { groups: [{ id: "g1", posts: ["x1", "x2"] }, { id: "g2", posts: ["x1", "y9"] }] });
    const c = run(page([], l, { sections: [{ name: "Garden", stories: 0, singles: 2, withLine: 0, groups: 0, groupIds: [] }] }), rec, l, host(rec, { runs: [{ at: T - H, status: "sent", model: "m", stories: 2, posts: 5, requests: 2 }, { at: rec.createdAt - H, status: "sent", model: "m", stories: 1, posts: 1, requests: 1 }] }));
    expect(c.get("I3-groups")).toMatchObject({ verdict: "n/a", detail: "groups=2 all_held_not_drawn=1 members_not_held=1" });
    expect(c.get("W-runs")).toMatchObject({ verdict: "n/a", detail: "since_edition=1 requests=2 story_runs=1" });
  });

  it("without a list or a record the list-based checks say n/a instead of guessing", () => {
    const c = run(page([], null), null, null);
    for (const id of ["I1-held", "I1-cap", "I1-lines", "I5-inputs"]) expect(c.get(id)?.verdict).toBe("n/a");
  });

  it("every line has an id, a verdict and a detail with ids and counts only", () => {
    const l = list(["m1a"]);
    const lines = digestChecks(page([pageStory(1)], l), record([recStory(1)]), l, host(record([recStory(1)])));
    expect(lines.map((x) => x.id)).toEqual(["I1-held", "I1-cap", "I1-lines", "I4-vocab", "I3-groups", "I5-inputs", "I6-sync", "W-runs"]);
    for (const x of lines) expect(x.detail).not.toMatch(/Headline|Writer|\s{2}/);
  });
});
