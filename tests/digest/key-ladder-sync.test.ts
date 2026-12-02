process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { MAX_KEY_BYTES, TRIM_STEPS, keyOf, trimState, type TrimStep } from "../../src/digest/sync/dataKey";
import type { EdState } from "../../src/digest/sync/state";
import { cachedStories } from "../../src/digest/editionHost";
import { DataJson, T0, device, mkPost, provider, world } from "./sync-harness";

// Two devices that meet only through data.json (what Obsidian Sync carries): A makes and writes the edition with a key limit so small that it must trim; B has none of A's folder files. Whatever A's key
// had to give up, B must adopt A's edition (no second edition, no new story requests); and a real device never loses an edition to the limit. Fixtures are invented.
const SINGLES = 40;
const authors = ["Ann", "Bo", "Cy", "Di"];

/** The cap at which the key is exactly trimmed to `step`: that step's size plus the key's envelope. */
function capFor(full: { da: DataJson }, step: TrimStep): number {
  const key = full.da.json[keyOf("devAaaa")] as { editions: EdState[] };
  const state = key.editions[0] as EdState;
  const envelope = JSON.stringify(key).length - JSON.stringify(state).length;
  return JSON.stringify(trimState(state, step)).length + envelope;
}

async function scenario(keyCap: number) {
  const prov = provider();
  const da = new DataJson();
  const db = new DataJson();
  const a = device("devAaaa", "iPhone", prov, T0, { data: da, keyCap });
  const b = device("devBbbb", "iPad", prov, T0 + 3600_000, { data: db, keyCap });
  const w = world();
  const singles = Array.from({ length: SINGLES }, (_, i) => mkPost(`Distinct remark ${i} about ${["tides", "ledgers", "kilns", "orchards", "drones"][i % 5]} number ${i * 7919}`, { authorName: authors[i % 4] ?? "Ann" }));
  const items = [...w.items, ...singles];
  const ia = await a.editions.open(items);
  const out = await a.write(ia.grouped.clusters, ia.grouped.mixed);
  return { prov, da, db, a, b, items, ia, out };
}
const storyRequests = (r: Array<{ body?: string }>): number => r.filter((x) => !(x.body ?? "").includes("<story id=") && (x.body ?? "").includes("<cluster id=")).length;

describe("key ladder, two devices through data.json only", () => {
  it("with the real limit nothing is trimmed", async () => {
    const t = await scenario(MAX_KEY_BYTES);
    expect(t.out.status).toBe("ok");
    expect(t.a.sync.ownKeyTrim()).toBeNull();
  });

  it("at every step B adopts A's edition: the same id, made by A, the same story texts, and no story request of its own", async () => {
    const full = await scenario(MAX_KEY_BYTES);
    const want = (await cachedStories(full.a.llm, await full.a.editions.current(), full.ia.grouped.clusters)).map((w) => w?.headline);
    expect(want.filter(Boolean).length).toBeGreaterThan(3);
    for (const st of TRIM_STEPS.slice(1, 4)) { // (the harness's provider writes no section cache, so the first step is the unit tests' business)
      const t = await scenario(capFor(full, st));
      expect(t.a.sync.ownKeyTrim()).toBe(st);
      expect(t.a.sync.ownKeyBytes()).toBeLessThanOrEqual(capFor(full, st));
      t.db.arrive(t.da, "devAaaa");
      const before = t.prov.requests.length;
      const ib = await t.b.editions.open(t.items);
      expect(ib.id).toBe(t.ia.id); // not a second edition
      expect(t.b.sync.info(t.ia.id).made?.device).toBe("devAaaa");
      const got = (await cachedStories(t.b.llm, await t.b.editions.current(), ib.grouped.clusters)).map((w) => w?.headline);
      expect(got.sort()).toEqual([...want].sort()); // the paid texts came through
      const o = await t.b.write(ib.grouped.clusters, ib.grouped.mixed);
      expect(["ok", "nothing-to-send"]).toContain(o.status);
      expect(storyRequests(t.prov.requests.slice(before))).toBe(0); // no story is paid for again
    }
  });

  it("the cost, if the person writes the digest on B after adoption: only the sections and lines requests for what the key left out (a handful, a few KB each), never a story text", async () => {
    const full = await scenario(MAX_KEY_BYTES);
    for (const st of ["lines", "singles"] as const) {
      const t = await scenario(capFor(full, st));
      t.db.arrive(t.da, "devAaaa");
      const ib = await t.b.editions.open(t.items);
      const before = t.prov.requests.length;
      await t.b.write(ib.grouped.clusters, ib.grouped.mixed);
      const extra = t.prov.requests.slice(before);
      expect(extra.length).toBeGreaterThan(0); // the missing lines and placements are asked for
      expect(extra.length).toBeLessThanOrEqual(6);
      expect(extra.every((r) => !(r.body ?? "").includes("<cluster id="))).toBe(true); // no story text
      expect(extra.every((r) => (r.body ?? "").length < 8000)).toBe(true);
    }
  });

  it("the marker alone still stops B from making its own edition (it has to pay for the texts itself, but there is one edition)", async () => {
    const full = await scenario(MAX_KEY_BYTES);
    const t = await scenario(capFor(full, "marker"));
    expect(t.a.sync.ownKeyTrim()).toBe("marker");
    t.db.arrive(t.da, "devAaaa");
    const ib = await t.b.editions.open(t.items);
    expect(ib.id).toBe(t.ia.id);
    expect(t.b.sync.info(t.ia.id).made?.device).toBe("devAaaa");
    expect((await t.b.sync.devicesSeen()).some((d) => d.device === "devAaaa")).toBe(true);
  });

  it("A's own page is untouched by what its key gave up: the folder files keep everything", async () => {
    const full = await scenario(MAX_KEY_BYTES);
    const t = await scenario(capFor(full, "marker"));
    expect(t.a.sync.ownKeyTrim()).toBe("marker");
    const mine = await t.a.editions.current();
    const want = await full.a.editions.current();
    expect(mine?.stories.map((x) => x.posts.length)).toEqual(want?.stories.map((x) => x.posts.length));
    expect(mine?.stories.every((x) => x.textKey)).toBe(true);
    expect(mine?.mixed).toHaveLength(want?.mixed.length ?? -1);
    expect(Object.keys(mine?.postLines ?? {})).toHaveLength(Object.keys(want?.postLines ?? {}).length);
    expect(mine?.sections).toEqual(want?.sections);
  });
});
