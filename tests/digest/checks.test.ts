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
  stories, sections: null, list: l, drawnLines: [], sync: { changeSeen: null, painted: T, paintedFrom: T }, posts: { inWindow: 10, v1: 10, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [], createdDays: [{ day: "2030-03-07", n: 0 }, { day: "2030-03-08", n: 0 }, { day: "2030-03-09", n: 0 }, { day: "2030-03-10", n: 0 }], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } }, ...over,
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
    expect(c.get("I1-cap")?.detail).toBe("beyond=1 held=1 ids=s16");
    expect(c.get("I1-held")?.verdict).toBe("ok");
  });

  it("1b. a recorded story with saved text and no held member that is not drawn counts as beyond (held=0): I1-cap fails; I1-held does not look at it", () => {
    const l = list(["m1a", "m1b"]);
    const rec = record([recStory(1), recStory(2), { id: "s3", posts: ["g1"], textKey: "key3", textPosts: ["g1"] }, { id: "s4", posts: ["g2"] }]);
    const c = run(page([pageStory(1)], l), rec, l);
    expect(c.get("I1-cap")).toMatchObject({ verdict: "fail", detail: "beyond=2 held=0 ids=s2,s3" }); // s4 has no text, so it is not a loss
    expect(c.get("I1-held")?.detail).toBe("checked=1 bad=0");
  });

  it("1c. every recorded story with text is drawn: I1-cap is ok with beyond=0 held=0", () => {
    const l = list(["m1a", "m1b"]);
    expect(run(page([pageStory(1)], l), record([recStory(1)]), l).get("I1-cap")).toMatchObject({ verdict: "ok", detail: "beyond=0 held=0" });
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

  it("2f. I10-rules (#364): n/a under v1 and when not recorded; under v2 it fails if a drawn story is not earned", () => {
    const l = list(["m1a"]);
    expect(run(page([], l), null, l).get("I10-rules")?.detail).toBe("not recorded");
    expect(run({ ...page([], l), storyRules: { rules: "v1", unearned: 0 } }, null, l).get("I10-rules")).toEqual({ id: "I10-rules", verdict: "n/a", detail: "rules=v1" });
    expect(run({ ...page([], l), storyRules: { rules: "v2", unearned: 0 } }, null, l).get("I10-rules")).toEqual({ id: "I10-rules", verdict: "ok", detail: "rules=v2 stories=0 unearned=0" });
    expect(run({ ...page([], l), storyRules: { rules: "v2", unearned: 2 } }, null, l).get("I10-rules")?.verdict).toBe("fail");
  });
  it("2e. I9-photos: an observation with the setting and two counts; 'not recorded' when the host draws no thumbnails", () => {
    const l = list(["m1a"]);
    expect(run({ ...page([], l), photos: { mode: "always", loading: 5, waiting: 0 } }, null, l).get("I9-photos")).toEqual({ id: "I9-photos", verdict: "n/a", detail: "mode=always loading=5 waiting=0" });
    expect(run({ ...page([], l), photos: { mode: "click", loading: 1, waiting: 4 } }, null, l).get("I9-photos")?.detail).toBe("mode=click loading=1 waiting=4");
    expect(run(page([], l), null, l).get("I9-photos")?.detail).toBe("not recorded");
  });
  it("2d. I8-images: an observation with counts only; 'not recorded' on an older fixture", () => {
    const l = list([]);
    expect(run({ ...page([], l), imageOnly: { singles: 2, inStories: 3 } }, null, l).get("I8-images")).toEqual({ id: "I8-images", verdict: "n/a", detail: "singles=2 in_stories=3" });
    expect(run(page([], l), null, l).get("I8-images")?.detail).toBe("not recorded");
  });
  it("2c. I7-catchall: one catch-all heading is ok, two fail, an older fixture is n/a", () => {
    const l = list(["m1a"]);
    expect(run({ ...page([], l), catchAllHeadings: 1 }, null, l).get("I7-catchall")?.verdict).toBe("ok");
    expect(run({ ...page([], l), catchAllHeadings: 2 }, null, l).get("I7-catchall")?.verdict).toBe("fail");
    expect(run(page([], l), null, l).get("I7-catchall")?.verdict).toBe("n/a");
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

  it("4. a joined change seen after the read of the last paint: I6-sync fails; read after it: ok", () => {
    const l = list([]);
    const sync = (changeSeen: number | null, painted: number | null, paintedFrom: number | null) => ({ sync: { changeSeen, painted, paintedFrom } });
    expect(run(page([], l, sync(T - 1000, T - 5000, T - 5100)), null, l).get("I6-sync")?.verdict).toBe("fail");
    expect(run(page([], l, sync(T - 5000, T - 1000, T - 1100)), null, l).get("I6-sync")?.verdict).toBe("ok");
    expect(run(page([], l, sync(null, T, T)), null, l).get("I6-sync")?.verdict).toBe("ok");
    expect(run(page([], l, sync(T - 1000, null, null)), null, l).get("I6-sync")?.verdict).toBe("fail"); // never painted
  });

  it("4b. a paint whose read started before the change and finished after it is stale: I6-sync fails (the paint time alone said ok)", () => {
    const l = list([]);
    const c = run(page([], l, { sync: { changeSeen: T - 3000, painted: T - 1000, paintedFrom: T - 5000 } }), null, l).get("I6-sync");
    expect(c?.verdict).toBe("fail");
    expect(c?.detail).toBe(`change_seen=${new Date(T - 3000).toISOString().slice(0, 16).replace("T", " ")}Z painted_from=${new Date(T - 5000).toISOString().slice(0, 16).replace("T", " ")}Z`);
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

  it("W-key: the settings key is ok up to 90% of its cap, fails above it, and says n/a when none is written", () => {
    const l = list([]);
    const k = (bytes: number | null) => run(page([], l), null, l, host(null, { key: { bytes, cap: 200_000 } })).get("W-key");
    expect(k(100_000)).toMatchObject({ verdict: "ok", detail: "bytes=100000 cap=200000 used_pct=50" });
    expect(k(180_000)?.verdict).toBe("ok");
    expect(k(180_001)).toMatchObject({ verdict: "fail", detail: "bytes=180001 cap=200000 used_pct=90" });
    expect(k(null)).toMatchObject({ verdict: "n/a", detail: "no key written" });
  });

  it("W-key (2/3 follow-ups): fails when the current edition exists, this device wrote to it and no key was written; n/a when no edition, no settings-file transport, or nothing of its own to carry", () => {
    const l = list([]);
    const rec = record([]);
    const k = (key: HostFacts["key"], r: RecordFacts | null = rec) => run(page([], l), r, l, host(r, { key })).get("W-key");
    expect(k({ bytes: null, cap: 200_000 })).toMatchObject({ verdict: "fail", detail: "edition exists, no key written" });
    expect(k({ bytes: null, cap: 200_000, transport: true, due: true })?.verdict).toBe("fail");
    expect(k({ bytes: null, cap: 200_000 }, null)).toMatchObject({ verdict: "n/a", detail: "no key written" }); // no edition
    expect(k({ bytes: null, cap: 200_000, transport: false })).toMatchObject({ verdict: "n/a", detail: "no settings-file transport" });
    expect(k({ bytes: null, cap: 200_000, due: false })).toMatchObject({ verdict: "n/a", detail: "this device wrote nothing of its own to this edition" });
    expect(k({ bytes: 100_000, cap: 200_000 })?.verdict).toBe("ok"); // a written key is judged by its size as before
    expect(k({ bytes: 100_000, cap: 200_000, behind: false })?.verdict).toBe("ok");
    expect(k({ bytes: 100_000, cap: 200_000, behind: true })).toMatchObject({ verdict: "fail", detail: "bytes=100000 cap=200000 used_pct=50 behind=yes" }); // an older key stays on disk while the edition no longer fits
  });

  it("2/3 follow-ups: a recorded single the page leaves out on purpose (outside the window, withdrawn, own) is not expected to be drawn: I1-lines ignores it", () => {
    const l = list(["x1", "x2", "x3"]);
    const rec = record([], { singleIds: ["x1", "x2", "x3"], linedIds: ["x1", "x2", "x3"], singlesLined: 3 });
    const p = page([], l, { drawnLines: ["x1", "x2"], liveIds: ["x1", "x2"], notLive: { x3: "before-window" } });
    expect(run(p, rec, l).get("I1-lines")).toMatchObject({ verdict: "ok", detail: "checked=2 missing=0" });
    // without the live facts (an older fixture) nothing changes: the post counts and is missing
    expect(run(page([], l, { drawnLines: ["x1", "x2"] }), rec, l).get("I1-lines")).toMatchObject({ verdict: "fail", detail: "checked=3 missing=1 ids=x3" });
    // a live post that is not drawn still fails
    expect(run(page([], l, { drawnLines: ["x1"], liveIds: ["x1", "x2"], notLive: { x3: "withdrawn" } }), rec, l).get("I1-lines")).toMatchObject({ verdict: "fail", detail: "checked=2 missing=1 ids=x2" });
  });

  it("2/3 follow-ups: a group the window cuts (a member is not live) is counted as cut, not as a group that should have been drawn", () => {
    const l = list(["g1", "g2", "g3"]);
    const rec = record([], { groups: [{ id: "grp", posts: ["g1", "g2", "g3"] }] });
    const cut = run(page([], l, { sections: [], liveIds: ["g1", "g2"], notLive: { g3: "before-window" } }), rec, l).get("I3-groups");
    expect(cut).toMatchObject({ verdict: "n/a", detail: "groups=1 all_held_not_drawn=0 members_not_held=0 cut_by_window=1" });
    const whole = run(page([], l, { sections: [], liveIds: ["g1", "g2", "g3"] }), rec, l).get("I3-groups");
    expect(whole).toMatchObject({ detail: "groups=1 all_held_not_drawn=1 members_not_held=0 cut_by_window=0" });
  });

  it("2/3 follow-ups: at_cap says yes only when the list's cap could have cut the window (the oldest post is newer than the window's start)", () => {
    const rec = record([{ id: "s1", posts: ["q1", "q2"] }]);
    const reached = list(ids(201, "q"), { oldestObservedAt: T - 40 * H }); // more than the cap, but it reaches back past the start
    expect(run(page([], reached), rec, reached).get("I5-inputs")?.detail).toContain("at_cap=no");
    const cut = list(ids(200, "q"), { oldestObservedAt: T - 20 * H });
    expect(run(page([], cut), rec, cut).get("I5-inputs")?.detail).toContain("at_cap=yes");
  });

  it("without a list or a record the list-based checks say n/a instead of guessing", () => {
    const c = run(page([], null), null, null);
    for (const id of ["I1-held", "I1-cap", "I1-lines", "I5-inputs"]) expect(c.get(id)?.verdict).toBe("n/a");
  });

  it("every line has an id, a verdict and a detail with ids and counts only", () => {
    const l = list(["m1a"]);
    const lines = digestChecks(page([pageStory(1)], l), record([recStory(1)]), l, host(record([recStory(1)])));
    expect(lines.map((x) => x.id)).toEqual(["I1-held", "I1-cap", "I1-lines", "I2-writers", "I4-vocab", "I3-groups", "I5-inputs", "I6-sync", "I7-catchall", "I8-images", "I9-photos", "I7-adopt", "R-store", "R-missing", "I10-rules", "W-runs", "W-key"]);
    for (const x of lines) expect(x.detail).not.toMatch(/Headline|Writer|\s{2}/);
  });

  it("I2-writers: the devices that paid on this edition (an observation); more than one says a text may have been paid twice", () => {
    const l = list(["m1a", "m1b"]);
    const one = record([recStory(1)], { usageBy: [{ device: "devAaaa", tokens: 900 }] });
    expect(run(page([pageStory(1)], l), one, l).get("I2-writers")).toEqual({ id: "I2-writers", verdict: "n/a", detail: "devices=1 ids=devA" });
    const two = record([recStory(1)], { usageBy: [{ device: "devAaaa", tokens: 900 }, { device: "devBbbb", tokens: 400 }] });
    expect(run(page([pageStory(1)], l), two, l).get("I2-writers")).toMatchObject({ verdict: "n/a", detail: "devices=2 ids=devA,devB paid_twice=possible" });
    expect(run(page([pageStory(1)], l), record([recStory(1)]), l).get("I2-writers")?.detail).toBe("not known");
    expect(run(page([], null), null, null).get("I2-writers")?.detail).toBe("no record");
  });

  it("I5-inputs and I1-cap keep their verdicts and say refreshed=no only when no Refresh has answered on this page", () => {
    const l = list(["m1a", "m1b"]);
    const rec = record([recStory(1)]);
    const before = run(page([pageStory(1)], l, { refreshed: false }), rec, l);
    expect(before.get("I5-inputs")).toMatchObject({ verdict: "ok" });
    expect(before.get("I5-inputs")?.detail).toMatch(/ refreshed=no$/);
    expect(before.get("I1-cap")).toMatchObject({ verdict: "ok", detail: "beyond=0 held=0 refreshed=no" });
    const after = run(page([pageStory(1)], l, { refreshed: true }), rec, l);
    expect(after.get("I5-inputs")?.detail).not.toContain("refreshed");
    expect(after.get("I1-cap")?.detail).toBe("beyond=0 held=0");
    const missing = run(page([pageStory(1)], list(["m1a"]), { refreshed: false }), rec, list(["m1a"]));
    expect(missing.get("I5-inputs")?.verdict).toBe("fail");
  });
});

describe("I7-adopt (reader sync phase 2)", () => {
  it("is an observation: counts only, and n/a when not recorded or without a record", () => {
    const l = list([]);
    const get = (rec: RecordFacts | null, a: HostFacts["adopt"]) => run(page([], l), rec, l, host(rec, a === undefined ? {} : { adopt: a })).get("I7-adopt");
    expect(get(null, undefined)).toMatchObject({ verdict: "n/a", detail: "not recorded" });
    expect(get(null, null)).toMatchObject({ verdict: "n/a", detail: "no record" });
    expect(get(record([recStory(1)]), { yielded: 3, blind: 2, maker: false, devices: 2 })).toMatchObject({ verdict: "n/a", detail: "devices=2 maker=other own_blind=2 blind_yielded=3 texts_kept=1" });
  });
});

describe("R-store (reader sync phase 3)", () => {
  it("is an observation: counts only, n/a when not recorded or without a cache", () => {
    const l = list([]);
    const get = (s: HostFacts["store"]) => run(page([], l), null, l, host(null, s === undefined ? {} : { store: s })).get("R-store");
    expect(get(undefined)).toMatchObject({ verdict: "n/a", detail: "not recorded" });
    expect(get(null)).toMatchObject({ verdict: "n/a", detail: "no cache on this device" });
    expect(get({ rows: 812, bytes: 2_097_152, oldestDay: "2030-02-01", foreign: 0, migrated: true })).toMatchObject({ verdict: "n/a", detail: "rows=812 kb=2048 oldest_day=2030-02-01 foreign_files=0 migrated=yes" });
  });
});

describe("R-missing (reader sync phase 4)", () => {
  it("is an observation: counts and reasons only", () => {
    const l = list([]);
    const get = (m: HostFacts["missing"]) => run(page([], l), null, l, host(null, m === undefined ? {} : { missing: m })).get("R-missing");
    expect(get(undefined)).toMatchObject({ verdict: "n/a", detail: "not recorded" });
    expect(get(null)).toMatchObject({ verdict: "n/a", detail: "nothing named this session" });
    expect(get({ named: 5, fetched: 3, unresolved: 2, why: { "not-imported": 1, offline: 1 }, requests: 6 })).toMatchObject({ verdict: "n/a", detail: "named=5 fetched=3 unresolved=2 not-imported=1 offline=1 requests=6" });
  });
});
