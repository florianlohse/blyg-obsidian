process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { keyOf } from "../../src/digest/sync/dataKey";
import { autoDue } from "../../src/digest/autoWrite";
import { emptyStore, type LlmStore } from "../../src/digest/llm";
import type { DataPort } from "../../src/digest/sync/dataPort";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import { keyFactsOf } from "../../src/digest/keyFacts";
import { DataJson, T0, device, mkPost, provider, world, ship } from "./sync-harness";

// The follow-up to the closing fixes (PR A′): the automatic attempt's later updates sync, and the key write is honest about what it did.
// Two invented blygs, "Ann's notes" and "Bo's log"; no real names.
const SETTINGS = { useAi: true, autoWrite: true, endpoint: "https://api.example.com/", dailyTokenCeiling: 0 };
const consented = (store: LlmStore): LlmStore => ({ ...store, consent: { host: "api.example.com", model: "test-model", at: 1 } });
const withConsent = <T extends { local: { store: LlmStore } }>(d: T): T => ((d.local.store = consented(d.local.store)), d);
const T = Date.parse("2030-03-10T12:00:00Z");
const page = (): PageFacts => ({
    listPosts: 0, refreshed: true, since: T - 29 * 3600_000, until: T, postCount: 0, added: 0, singles: 0, letters: 0, corrections: 0, retractions: 0, checking: false, viewingEarlier: false, aiOn: true, stories: [], sections: null, list: null, drawnLines: [], sync: { changeSeen: null, painted: T, paintedFrom: T },
    posts: { inWindow: 0, v1: 0, v2: 0, more: 0, read: 0, revisedOlderThanSince: 0, backlog: [], createdDays: [], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } },
  });
const itemsOf = (): ReturnType<typeof world>["items"] => {
  const w = world();
  const singles = Array.from({ length: 20 }, (_, i) => mkPost(`Bo's log, entry ${i} about ${["tides", "kilns", "orchards"][i % 3]} number ${i * 7919}`, { authorName: "Bo" }));
  return [...w.items, ...singles];
};
void emptyStore;

describe("A′2: the automatic attempt's later updates reach the other devices", () => {
  it("a keyed device's failure note and its device reach a second device (the claimant stays)", async () => {
    const prov = provider();
    const items = itemsOf();
    const a = withConsent(device("devAaaa", "keyed", prov, T0, { ceiling: 1 })); // the daily ceiling refuses the write
    const b = withConsent(device("devBbbb", "other", prov, T0 + 60_000));
    const ia = await a.editions.open(items);
    expect(await a.editions.claimAuto((rec) => autoDue(SETTINGS, rec, a.local.store, 5, true), a.id)).toBe(true);
    const o = await a.write(ia.grouped.clusters, ia.grouped.mixed, { auto: true });
    expect(o.status).not.toBe("ok");
    const mine = (await a.editions.current())?.auto;
    expect(mine?.note).toBeTruthy();
    ship(a, b);
    await b.editions.open(items);
    const theirs = (await b.editions.current())?.auto;
    expect(theirs?.by).toBe("devAaaa");
    expect(theirs?.note).toBe(mine?.note);
  });
});

/** A data.json whose own-key writes can be watched and interrupted. */
class WatchedData extends DataJson {
  onWritten: (() => void) | null = null;
  failWrites = false;
  override port(): DataPort {
    const p = super.port();
    return {
      read: () => p.read(),
      writeOwn: async (k, v) => {
        if (this.failWrites) throw new Error("write refused");
        await p.writeOwn(k, v);
        const f = this.onWritten;
        this.onWritten = null;
        f?.();
      },
    };
  }
}

describe("A′3a: a key write asked for at the end of another is not lost", () => {
  // A change arrives some microtasks after the running write finished; wherever it falls, the key on disk ends up carrying it.
  for (let ticks = 0; ticks <= 8; ticks++) {
    it(`a call ${ticks} microtask(s) after the write settles is written`, async () => {
      const data = new WatchedData();
      const d = device("devAaaa", "iPhone", provider(), T0, { data });
      await d.sync.load();
      await d.editions.open(itemsOf()); // the device has a state of its own, so its key has something to carry
      data.onWritten = null;
      let second: Promise<void> = Promise.resolve();
      data.onWritten = () => {
        let n = ticks;
        const fire = (): void => (n-- > 0 ? queueMicrotask(fire) : void (second = d.sync.addCost(T0, 2)));
        fire();
      };
      await d.sync.addCost(T0, 1);
      await new Promise((r) => setTimeout(r, 0));
      await second;
      const key = data.json[keyOf("devAaaa")] as { cost?: Record<string, number> };
      const total = Object.values(key?.cost ?? {}).reduce((s, n) => s + n, 0);
      expect(total).toBe(3);
    });
  }
});

describe("A′3b: the report says what the last key write did", () => {
  const facts = (d: ReturnType<typeof device>) => d.sync.keyWriteFacts();

  it("a write that landed: key_disk_at equals state_at and last_key_write is ok; an unchanged key says same", async () => {
    const prov = provider();
    const items = itemsOf();
    const d = withConsent(device("devAaaa", "iPhone", prov, T0, { data: new DataJson() }));
    const ed = await d.editions.open(items);
    await d.write(ed.grouped.clusters, ed.grouped.mixed);
    const f = facts(d);
    expect(["ok", "same"]).toContain(f.last); // later calls of one burst find the key already written
    expect(f.diskAt).not.toBeNull();
    expect(f.diskAt).toBe(f.stateAt);
    await d.sync.load(); // nothing changed: the key on disk is already what would be written
    expect(facts(d).last).toBe("same");
  });

  it("the first write of a new state says ok", async () => {
    const d = device("devAaaa", "iPhone", provider(), T0, { data: new DataJson() });
    expect(facts(d).last).toBeNull();
    await d.editions.open(itemsOf());
    expect(facts(d).last).toBe("ok");
  });

  it("an unreadable data.json: last_key_write=unreadable and the key on disk is older than the newest state", async () => {
    const prov = provider();
    const items = itemsOf();
    const data = new DataJson();
    const d = withConsent(device("devAaaa", "iPhone", prov, T0, { data }));
    const ed = await d.editions.open(items);
    await d.write(ed.grouped.clusters, ed.grouped.mixed);
    const before = facts(d);
    expect(before.diskAt).toBe(before.stateAt);
    d.setNow(T0 + 5 * 60_000);
    data.text = "{not json";
    await d.write(ed.grouped.clusters, ed.grouped.mixed, { resort: true }); // a newer state of this device; its key cannot be written
    const f = facts(d);
    expect(f.last).toBe("unreadable");
    expect(f.diskAt).not.toBeNull();
    expect((f.diskAt ?? 0) < (f.stateAt ?? 0)).toBe(true);
  });

  it("a refused write says error; the fact line carries the time in UTC", async () => {
    const data = new WatchedData();
    const d = device("devAaaa", "iPhone", provider(), T0, { data });
    await d.sync.load();
    await d.editions.open(itemsOf());
    data.failWrites = true;
    await d.sync.addCost(T0, 1);
    expect(facts(d).last).toBe("error");
    const line = keyFactsOf(d.sync, 200_000, null);
    expect(line.write?.last).toBe("error");
    expect(line.write?.at).toBeGreaterThan(0);
  });

  it("the report prints one fact line with both times (UTC), the result and its time", async () => {
    const data = new DataJson();
    const d = withConsent(device("devAaaa", "iPhone", provider(), T0, { data }));
    const ed = await d.editions.open(itemsOf());
    await d.write(ed.grouped.clusters, ed.grouped.mixed);
    const key = keyFactsOf(d.sync, 200_000, null);
    const host = { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "api.example.com" }, consentAt: null, record: null, runs: [], key } as unknown as HostFacts;
    const line = digestReport(page(), host, T).split("\n").find((l) => l.includes("last_key_write")) ?? "";
    expect(line).toMatch(/^facts: key_disk_at=\d{4}-\d\d-\d\d \d\d:\d\dZ state_at=\d{4}-\d\d-\d\d \d\d:\d\dZ last_key_write=ok @\d{4}-\d\d-\d\d \d\d:\d\dZ$/);
  });
});
void ship;
