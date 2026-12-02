process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { MAX_KEY_BYTES, TRIM_STEPS, buildPayload, trimState, type TrimStep } from "../../src/digest/sync/dataKey";
import { emptyState, projectEdition, setReg, type EdState } from "../../src/digest/sync/state";
import { digestChecks } from "../../src/digest/checks";
import type { HostFacts, PageFacts, RecordFacts } from "../../src/digest/report";

// The key ladder: when the current edition is over the key's limit, the key gives up what is cheapest to lose first, step by step, and never an edition's stories and their texts (the paid part)
// until the last step, a bare marker that still says "this edition exists" so another device does not make its own. Invented fixtures.
const DEV = "devAaaa";
const T0 = Date.parse("2030-03-10T07:00:00Z");

interface Shape { stories: number; members: number; singles: number }
/** An edition as a device writes it: stories with members and texts, single posts with a section, a line and a group, the section cache, bylines, the order, the window marker and the usage. */
function edition(shape: Shape): EdState {
  const s = emptyState(T0, DEV, "x", 1);
  s.created = { at: T0, d: DEV };
  let c = 0;
  const reg = (k: string, v: unknown): void => void setReg(s, k, v, ++c);
  let t = 0;
  for (let i = 0; i < shape.stories; i++) {
    const sid = `s${i}abcdef`;
    reg(`story/${sid}`, 1);
    reg(`sec/${sid}`, `Section ${i % 5}`);
    reg(`txt/${sid}`, { key: `hash${i}|4|m`, posts: Array.from({ length: shape.members }, (_, m) => `m${i}-${m}`.padEnd(26, "x")) });
    reg(`ai/hash${i}|4|m`, { headline: `Headline number ${i} about a subject`.padEnd(60, "."), summary: "A summary of the story that runs a good while, ".repeat(4), at: T0 + 5, posts: shape.members });
    for (let m = 0; m < shape.members; m++) {
      const id = `m${i}-${m}`.padEnd(26, "x");
      s.posts[id] = T0 + ++t;
      reg(`place/${id}`, sid);
    }
  }
  for (let i = 0; i < shape.singles; i++) {
    const id = `one${i}`.padEnd(26, "x");
    s.posts[id] = T0 + ++t;
    reg(`place/${id}`, "");
    reg(`pSec/${id}`, `Section ${i % 5}`);
    reg(`pLine/${id}`, `A line about the topic of single post number ${i}`.padEnd(60, "."));
    if (i % 3 === 0) reg(`pGrp/${id}`, "g1");
  }
  reg("gLine/g1", "A group line about what the author wrote");
  for (let i = 0; i < 5; i++) reg(`about/Section ${i}`, `What section ${i} is about, in a line`);
  for (let i = 0; i < 30; i++) reg(`sx/key${i}`, { names: ["A", "B", "C"], text: "section cache ".repeat(20) });
  reg("order", ["Section 0", "Section 1", "Section 2", "Section 3", "Section 4"]);
  reg("win", 2);
  reg("editor", "editor");
  reg(`usage/${DEV}`, { tokens: 14627, cost: 0.0026 });
  return s;
}
const SHAPE: Shape = { stories: 8, members: 4, singles: 120 };
const size = (s: EdState): number => JSON.stringify(s).length;
const keys = (s: EdState | undefined, prefix: string): string[] => Object.keys(s?.regs ?? {}).filter((k) => k.startsWith(prefix));
const only = (p: ReturnType<typeof buildPayload>): EdState | undefined => p?.payload.editions[0];

describe("the ladder", () => {
  it("has five steps, in the order cache, lines, placement, singles, marker, and each is smaller than the one before", () => {
    expect(TRIM_STEPS).toEqual(["cache", "lines", "placement", "singles", "marker"]);
    const full = edition(SHAPE);
    const sizes = [size(full), ...TRIM_STEPS.map((st) => size(trimState(full, st)))];
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThan(sizes[i - 1] as number);
  });
  it("an edition that fits is carried whole (minus the day-switcher record), with no trim", () => {
    const built = buildPayload([edition(SHAPE)], DEV);
    expect(built?.trim).toBeNull();
    expect(keys(only(built), "sx/")).toHaveLength(30);
    expect(keys(only(built), "pLine/")).toHaveLength(120);
  });
  it("each step is taken only when the one before still does not fit, and drops exactly its registers", () => {
    const full = edition(SHAPE);
    const cap = (st: TrimStep): number => size(trimState(full, st)) + 400; // room for the envelope
    const expectations: Record<TrimStep, (e: EdState) => void> = {
      cache: (e) => void (expect(keys(e, "sx/")).toHaveLength(0), expect(keys(e, "pLine/")).toHaveLength(120), expect(keys(e, "pSec/")).toHaveLength(120)),
      lines: (e) => void (expect(keys(e, "pLine/")).toHaveLength(0), expect(keys(e, "about/")).toHaveLength(0), expect(keys(e, "pSec/")).toHaveLength(120)),
      placement: (e) => void (expect([keys(e, "pSec/"), keys(e, "pGrp/"), keys(e, "gLine/")].flat()).toHaveLength(0), expect(keys(e, "place/").length).toBe(120 + 32)),
      singles: (e) => void (expect(keys(e, "place/")).toHaveLength(32), expect(Object.keys(e.posts)).toHaveLength(32)),
      marker: (e) => void (expect(keys(e, "story/")).toHaveLength(0), expect(keys(e, "txt/")).toHaveLength(0), expect(keys(e, "ai/")).toHaveLength(0)),
    };
    for (const st of TRIM_STEPS) {
      const built = buildPayload([full], DEV, {}, cap(st));
      expect(built?.trim).toBe(st);
      expect(built?.bytes).toBeLessThanOrEqual(cap(st));
      expectations[st](only(built) as EdState);
    }
  });
  it("every step before the marker keeps every story, its members, its section, its text pointer and its text, and the record's order, window marker and usage", () => {
    const full = edition(SHAPE);
    for (const st of ["cache", "lines", "placement", "singles"] as const) {
      const built = buildPayload([full], DEV, {}, size(trimState(full, st)) + 400);
      const e = only(built) as EdState;
      expect(keys(e, "story/")).toHaveLength(8);
      expect(keys(e, "txt/")).toHaveLength(8);
      expect(keys(e, "ai/")).toHaveLength(8);
      expect(keys(e, "sec/")).toHaveLength(8);
      expect(e.regs.order && e.regs.win && e.regs.editor && e.regs[`usage/${DEV}`]).toBeTruthy();
      expect(e.created).toEqual({ at: T0, d: DEV });
      const rec = projectEdition(e);
      expect(rec?.stories).toHaveLength(8);
      for (const s of rec?.stories ?? []) expect(s.posts).toHaveLength(4);
      const want = projectEdition(full)?.stories.map((s) => [s.id, s.textKey, s.textPosts, s.section]);
      expect(rec?.stories.map((s) => [s.id, s.textKey, s.textPosts, s.section])).toEqual(want);
    }
  });
  it("the singles' step leaves the single posts out of the record (they are found again by the adopting device), the placement step leaves them in the Mixed bag without a section", () => {
    const full = edition(SHAPE);
    const placement = projectEdition(only(buildPayload([full], DEV, {}, size(trimState(full, "placement")) + 400)) as EdState);
    expect(placement?.mixed).toHaveLength(120);
    expect(placement?.postSections).toBeUndefined();
    expect(placement?.postLines).toBeUndefined();
    const singles = projectEdition(only(buildPayload([full], DEV, {}, size(trimState(full, "singles")) + 400)) as EdState);
    expect(singles?.mixed).toHaveLength(0);
    expect(Object.keys(singles?.seen ?? {})).toHaveLength(32);
  });
  it("the marker keeps that the edition exists: its id, its creator, its window rule, its order and the usage; no story, no post", () => {
    const full = edition(SHAPE);
    const built = buildPayload([full], DEV, {}, size(trimState(full, "marker")) + 400);
    const e = only(built) as EdState;
    expect(built?.trim).toBe("marker");
    expect(e.id).toBe(T0);
    expect(e.created).toEqual({ at: T0, d: DEV });
    expect(Object.keys(e.posts)).toHaveLength(0);
    expect(Object.keys(e.regs).sort()).toEqual(["editor", "order", `usage/${DEV}`, "win"].sort());
    const rec = projectEdition(e);
    expect(rec?.id).toBe(T0);
    expect(rec?.stories).toEqual([]);
    expect(rec?.win).toBe(2);
  });
  it("nothing is refused unless even the marker does not fit, and the day-switcher record is never carried", () => {
    const full = edition(SHAPE);
    setReg(full, "hist", { id: T0, at: 1, stories: [] }, 999);
    expect(buildPayload([full], DEV, {}, 300)).toBeNull();
    for (const st of TRIM_STEPS) expect(keys(only(buildPayload([full], DEV, {}, size(trimState(full, st)) + 400)), "hist")).toHaveLength(0);
  });
  it("does not change the states it was given", () => {
    const full = edition(SHAPE);
    const before = JSON.stringify(full);
    buildPayload([full], DEV, {}, 5000);
    expect(JSON.stringify(full)).toBe(before);
  });
  it("an extreme day (100 stories, 3000 single posts) is carried within the real limit, with every story and its text", () => {
    const huge = edition({ stories: 100, members: 6, singles: 3000 });
    expect(size(huge)).toBeGreaterThan(MAX_KEY_BYTES * 3);
    const built = buildPayload([huge], DEV);
    expect(built).not.toBeNull();
    expect(built?.bytes).toBeLessThanOrEqual(MAX_KEY_BYTES);
    expect(["singles", "marker"]).toContain(built?.trim);
    expect(built?.trim).toBe("singles");
    const e = only(built) as EdState;
    expect(keys(e, "txt/")).toHaveLength(100);
    expect(keys(e, "ai/")).toHaveLength(100);
    expect(projectEdition(e)?.stories).toHaveLength(100);
  });
});

describe("the ladder, over many shapes and limits", () => {
  it("never exceeds the limit, takes more steps as the limit shrinks, and keeps every story with its text until the marker", () => {
    const shapes: Shape[] = [{ stories: 0, members: 0, singles: 50 }, { stories: 3, members: 3, singles: 0 }, { stories: 12, members: 5, singles: 400 }, { stories: 60, members: 8, singles: 1500 }];
    for (const shape of shapes) {
      const full = edition(shape);
      let last = -1;
      for (const cap of [1_000_000, 200_000, 120_000, 80_000, 40_000, 20_000, 8_000, 3_000, 1_000]) {
        const built = buildPayload([full], DEV, {}, cap);
        if (built === null) {
          expect(cap).toBeLessThan(700); // only a limit below the marker's own size refuses
          continue;
        }
        expect(built.bytes).toBeLessThanOrEqual(cap);
        const step = built.trim === null ? -1 : TRIM_STEPS.indexOf(built.trim);
        expect(step).toBeGreaterThanOrEqual(last); // a smaller limit never takes fewer steps
        last = step;
        const e = built.payload.editions[0] as EdState;
        if (built.trim !== "marker") {
          expect(keys(e, "txt/")).toHaveLength(shape.stories);
          expect(keys(e, "ai/")).toHaveLength(shape.stories);
          expect(projectEdition(e)?.stories ?? []).toHaveLength(shape.stories);
        }
        const reread = JSON.parse(JSON.stringify(built.payload)) as { editions: EdState[] };
        expect(reread.editions[0]?.id).toBe(T0); // survives the file
      }
    }
  });
});

describe("W-key and the report know the step", () => {
  const rec = { id: 1000, createdAt: 1000, stories: [], singles: 0, singlesSectioned: 0, singlesLined: 0, singleIds: [], linedIds: [], groups: [], order: [] } as unknown as RecordFacts;
  const page = { since: 0, until: 1, stories: [], drawnLines: [], sections: null, sync: { changeSeen: null, paintedFrom: null } } as unknown as PageFacts;
  const wkey = (key: HostFacts["key"]) => digestChecks(page, rec, null, { key, runs: [] } as unknown as HostFacts).find((c) => c.id === "W-key");
  it("a trimmed key is ok and says which step; a marker-only key fails", () => {
    const base = { bytes: 150_000, cap: 200_000, carries: [{ id: 1000, registers: 900, bytes: 150_000 }] };
    expect(wkey({ ...base, trim: null })?.detail).not.toContain("trim=");
    expect(wkey({ ...base, trim: "lines" })).toMatchObject({ verdict: "ok", detail: expect.stringContaining("trim=lines") as string });
    expect(wkey({ ...base, trim: "singles" })?.verdict).toBe("ok");
    expect(wkey({ ...base, trim: "marker" })).toMatchObject({ verdict: "fail", detail: expect.stringContaining("trim=marker") as string });
  });
});
