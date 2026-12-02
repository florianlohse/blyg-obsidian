process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { KEY_EDITIONS, MAX_KEY_BYTES, buildPayload, readKeys, keyOf } from "../../src/digest/sync/dataKey";
import { digestChecks } from "../../src/digest/checks";
import type { PageFacts } from "../../src/digest/report";
import { emptyState, setReg, type EdState } from "../../src/digest/sync/state";
import type { HostFacts, RecordFacts } from "../../src/digest/report";

// The key diet: the settings-file key is the handover of the CURRENT edition. It carries one edition, never the day-switcher record (`hist`, kept in this device's own files), and when even that
// does not fit it drops the optional registers (section cache, lines, bylines) before it refuses to write. W-key judges the newest edition alone.
const regsOf = (s: EdState | undefined): string[] => Object.keys(s?.regs ?? {});
const edition = (id: number, fill: Array<[string, number, number]>): EdState => {
  const s = emptyState(id, "devAaaa", "iPhone", id);
  let c = 0;
  for (const [prefix, n, size] of fill) for (let i = 0; i < n; i++) setReg(s, `${prefix}${i}`, "x".repeat(size), ++c);
  return s;
};

describe("what the key carries", () => {
  it("one edition, the newest, and never its day-switcher record", () => {
    const eds = [1, 2, 3].map((i) => edition(i * 1000, [["hist", 1, 50], ["txt/s", 5, 40], ["ai/k", 5, 200]]));
    const built = buildPayload(eds, "devAaaa");
    expect(KEY_EDITIONS).toBe(1);
    expect(built?.payload.editions.map((e) => e.id)).toEqual([3000]);
    const regs = regsOf(built?.payload.editions[0]);
    expect(regs.some((k) => k === "hist")).toBe(false);
    expect(regs.filter((k) => k.startsWith("txt/") || k.startsWith("ai/"))).toHaveLength(10); // the texts stay
  });
  // The required registers (record, texts) are about 140 KB here; the optional ones make it too big.
  const base: Array<[string, number, number]> = [["place/", 300, 40], ["ai/k", 520, 160], ["txt/s", 100, 60]];
  const count = (e: EdState | undefined, prefix: string): number => regsOf(e).filter((k) => k.startsWith(prefix)).length;
  it("a newest edition that does not fit drops the section cache first; its lines and bylines stay when that is enough", () => {
    const built = buildPayload([edition(9, [...base, ["sx/k", 200, 400], ["pLine/", 30, 90], ["about/", 5, 80]])], "devAaaa");
    expect(built).not.toBeNull();
    expect(built?.bytes).toBeLessThanOrEqual(MAX_KEY_BYTES);
    const e = built?.payload.editions[0];
    expect(count(e, "sx/")).toBe(0);
    expect(count(e, "pLine/")).toBe(30);
    expect(count(e, "about/")).toBe(5);
    expect(count(e, "ai/")).toBe(520); // texts kept
    expect(count(e, "txt/")).toBe(100);
  });
  it("then the lines and bylines go too, and the texts and the record are kept", () => {
    const built = buildPayload([edition(9, [...base, ["sx/k", 200, 400], ["pLine/", 1000, 90], ["about/", 7, 80]])], "devAaaa");
    expect(built).not.toBeNull();
    expect(built?.bytes).toBeLessThanOrEqual(MAX_KEY_BYTES);
    const e = built?.payload.editions[0];
    expect([count(e, "sx/"), count(e, "pLine/"), count(e, "about/")]).toEqual([0, 0, 0]);
    expect([count(e, "ai/"), count(e, "txt/"), count(e, "place/")]).toEqual([520, 100, 300]);
  });
  it("an edition that fits as it is keeps its section cache, lines and bylines", () => {
    const small = edition(9, [["place/", 50, 40], ["sx/k", 3, 300], ["pLine/", 40, 90], ["about/", 5, 80]]);
    const regs = regsOf(buildPayload([small], "devAaaa")?.payload.editions[0]);
    expect(regs.filter((k) => k.startsWith("sx/")).length + regs.filter((k) => k.startsWith("pLine/")).length + regs.filter((k) => k.startsWith("about/")).length).toBe(48);
  });
  it("an edition whose stories and texts alone exceed the cap is not refused: the key falls back to the marker (the ladder, see key-ladder.test.ts)", () => {
    const built = buildPayload([edition(9, [["ai/k", 1500, 160]])], "devAaaa");
    expect(built?.trim).toBe("marker");
    expect(regsOf(built?.payload.editions[0]).some((k) => k.startsWith("ai/"))).toBe(false);
  });
  it("a key read back keeps the size of each edition it carries", () => {
    const built = buildPayload([edition(9, [["place/", 50, 40]])], "devAaaa");
    const k = readKeys({ [keyOf("devAaaa")]: built?.payload }).find((x) => x.device === "devAaaa");
    expect(k?.editionBytes).toHaveLength(1);
    expect(k?.editionBytes[0]).toBeGreaterThan(1000);
    expect(k?.editionBytes[0]).toBeLessThan(built?.bytes ?? 0);
  });
});

const rec = { id: 1000, createdAt: 1000, stories: [], singles: 0, singlesSectioned: 0, singlesLined: 0, singleIds: [], linedIds: [], groups: [], order: [] } as unknown as RecordFacts;
const page = { since: 0, until: 1, stories: [], drawnLines: [], sections: null, sync: { changeSeen: null, paintedFrom: null } } as unknown as PageFacts;
const wkey = (key: HostFacts["key"]) => digestChecks(page, rec, null, { key, runs: [] } as unknown as HostFacts).find((c) => c.id === "W-key");

describe("W-key judges the newest edition alone", () => {
  const cap = 200_000;
  it("a key of an older build that still carries three editions is ok while the newest is small; the newest alone above 90% fails", () => {
    const old = { bytes: 194_974, cap, carries: [{ id: 1000, registers: 197, bytes: 26_000 }, { id: 900, registers: 456, bytes: 60_000 }, { id: 800, registers: 833, bytes: 105_000 }] };
    expect(wkey(old)).toMatchObject({ verdict: "ok", detail: "bytes=194974 cap=200000 used_pct=97 newest_bytes=26000 newest_pct=13" });
    expect(wkey({ ...old, carries: [{ id: 1000, registers: 900, bytes: 181_000 }] })).toMatchObject({ verdict: "fail", detail: expect.stringContaining("newest_pct=90") as string });
    expect(wkey({ ...old, behind: true })?.verdict).toBe("fail"); // as before
  });
});
