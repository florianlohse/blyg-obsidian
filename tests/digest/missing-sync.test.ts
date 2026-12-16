process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { MAX_KEY_BYTES, keyOf, trimState } from "../../src/digest/sync/dataKey";
import type { EdState } from "../../src/digest/sync/state";
import { DataJson, T0, device, mkPost, provider } from "./sync-harness";

// Reader sync phase 4 through the real store: device A opens an edition and writes it; B receives only A's key (data.json) and holds fewer posts. B's edition names the posts it lacks, and now says
// where each is (post id and subscription) so the Daily can fetch it by id; with the table given up under a tight key, B still adopts the edition and falls back to the list re-read.
const authors = ["Ann", "Bo", "Cy", "Di"];
const all = Array.from({ length: 12 }, (_, i) => mkPost(`Distinct remark ${i} about ${["tides", "ledgers", "kilns", "orchards", "drones"][i % 5]} number ${i * 7919}`, { authorName: authors[i % 4] ?? "Ann", subscriptionId: i % 2 ? "subOdd" : "subEven" }));

async function scenario(keyCap?: number) {
  const prov = provider();
  const da = new DataJson();
  const db = new DataJson();
  const a = device("devAaaa", "iPhone", prov, T0, { data: da, ...(keyCap ? { keyCap } : {}) });
  const b = device("devBbbb", "iPad", prov, T0 + 3600_000, { data: db, ...(keyCap ? { keyCap } : {}) });
  const ia = await a.editions.open(all);
  await a.write(ia.grouped.clusters, ia.grouped.mixed);
  db.arrive(da, "devAaaa");
  return { da, db, a, b, ia };
}

describe("a device that lacks posts the edition names learns where to fetch them", () => {
  it("B names the missing posts with their subscriptions", async () => {
    const t = await scenario();
    const held = all.slice(0, 8);
    const ib = await t.b.editions.open(held);
    expect(ib.id).toBe(t.ia.id);
    expect(ib.missing).toBe(4);
    expect(ib.missingRefs?.map((r) => r.id).sort()).toEqual(all.slice(8).map((p) => p.remoteId).sort());
    for (const r of ib.missingRefs ?? []) expect(r.sub).toBe(all.find((p) => p.remoteId === r.id)?.subscriptionId);
    // once B holds them, the edition names nothing missing, and B's own register adds nothing a table did not say
    const done = await t.b.editions.open(all);
    expect(done.missing).toBeUndefined();
    expect(done.missingRefs).toBeUndefined();
  });
  it("under a key so tight that the table is given up, B adopts the edition and the list re-read stays the way", async () => {
    const full = await scenario();
    const key = full.da.json[keyOf("devAaaa")] as { editions: EdState[] };
    const state = key.editions[0] as EdState;
    const envelope = JSON.stringify(key).length - JSON.stringify(state).length;
    const cap = JSON.stringify(trimState(state, "placement")).length + envelope;
    const t = await scenario(cap);
    expect(t.a.sync.ownKeyTrim()).toBe("placement");
    const ib = await t.b.editions.open(all.slice(0, 8));
    expect(ib.id).toBe(t.ia.id);
    expect(ib.missing).toBeGreaterThan(0);
    expect(ib.missingRefs).toBeUndefined();
  });
  it("the table is part of A's key and costs a small share of it", async () => {
    const t = await scenario();
    const state = (t.da.json[keyOf("devAaaa")] as { editions: EdState[] }).editions[0] as EdState;
    expect(Object.keys(state.regs).filter((k) => k.startsWith("subs/"))).toEqual(["subs/devAaaa"]);
    expect(JSON.stringify(state.regs["subs/devAaaa"]).length).toBeLessThan(MAX_KEY_BYTES / 20);
  });
});
