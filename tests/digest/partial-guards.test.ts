process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { applyChange, emptyState } from "../../src/digest/sync/state";
import type { EditionRec } from "../../src/digest/edition";
import { recordSections } from "../../src/digest/sectionRecord";
import type { LlmStore } from "../../src/digest/llm";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";
import { T0, device, mkPost, ship, type Device } from "./sync-harness";

// Partial-view guards (PR B): a device that holds only part of an edition must not erase, rename or reorder what it did not see.
// Fixture: three invented authors (Ann, Bo, Cy); Ann's three posts are one group in one section; 68 single posts over six sections; four stories.
const V1 = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
const V2 = ["Uno", "Dos", "Tres", "Cuatro", "Cinco", "Seis"];
const consented = (store: LlmStore): LlmStore => ({ ...store, consent: { host: "api.example.com", model: "test-model", at: 1 } });
const wrap = (text: string, stop = "end_turn"): RawResponse => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: stop, content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 } }) });

/** A provider that answers story texts and sections requests; `names` is the vocabulary a full request uses, `later(n)` can refuse (cut off) every sections request after the first. */
function sorter(opts: { names: () => string[]; cutAfterFirst?: () => boolean; spreadAnn?: () => boolean }) {
  const p = {
    requests: [] as RawRequest[],
    sections: 0,
    transport: async (r: RawRequest): Promise<RawResponse> => {
      p.requests.push(r);
      const c = (JSON.parse(r.body ?? "") as { messages: Array<{ content: string }> }).messages[0]?.content ?? "";
      if (!c.includes("<story id=") && !c.includes("<post id=")) {
        const ids = [...c.matchAll(/<cluster id="(\d+)">/g)].map((m) => Number(m[1]));
        return wrap(JSON.stringify({ clusters: ids.map((id) => ({ id, headline: `Headline ${id}`, summary: `Summary ${id}.` })) }));
      }
      p.sections++;
      if (opts.cutAfterFirst?.() && p.sections > 1) return wrap('{"sections":[{"name":"X"', "max_tokens");
      const known = [...c.matchAll(/<section(?: about="[^"]*")?>([^<]*)<\/section>/g)].map((m) => m[1] as string);
      const names = known.length ? known : opts.names();
      const authors = new Map([...c.matchAll(/<post id="(\d+)" author="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
      const stories = [...c.matchAll(/<story id="(\d+)"/g)].map((m) => Number(m[1]));
      const posts = [...c.matchAll(/<post id="(\d+)"/g)].map((m) => Number(m[1]));
      const where = (id: number): number => (authors.get(id) === "Ann" && !opts.spreadAnn?.() ? 0 : id % names.length);
      return wrap(JSON.stringify({ sections: names.map((name, k) => ({ name, ...(known.length ? {} : { about: `About ${name}` }), stories: stories.filter((i) => i % names.length === k), posts: posts.filter((i) => where(i) === k).map((id) => ({ id, line: `${authors.get(id)} on item ${id}` })) })) }));
    },
  };
  return p;
}

let n = 0;
/** Words no other post shares, so no two single posts cluster into a story. */
const own = (k: number): string => Array.from({ length: 6 }, (_, j) => `zq${k.toString(36)}x${j}${"abcdefghij"[(k + j) % 10]}`).join(" ");
/** 68 single posts: Ann's three on one blyg, every other post on a blyg of its own (so no second group forms); plus four stories (a post and a reply each). */
function fixture(): { stories: ReadingPost[]; singles: ReadingPost[]; ann: ReadingPost[] } {
  const stories: ReadingPost[] = [];
  ["harbour lantern tide", "orchard cider press", "glacier survey drone", "market ledger tariff"].forEach((t, k) => {
    const a = mkPost(`Lead ${k} notes about ${t} and the long walk home today.`, { authorName: "Bo", origin: `https://lead${k}.example.com/`, at: T0 - 7_200_000 + k * 1000 });
    const b = mkPost(`Reply ${k}: yes.`, { isReply: true, stubTarget: { origin: `https://lead${k}.example.com/`, id: a.remoteId }, authorName: "Cy", origin: `https://lead${k}.example.com/`, at: T0 - 7_000_000 + k * 1000 });
    stories.push(a, b);
  });
  const ann = [0, 1, 2].map((i) => mkPost(`Ann's notes ${own(1000 + i)}`, { authorName: "Ann", origin: "https://ann.example.com/", at: T0 - 6_000_000 + i * 1000 }));
  const rest = Array.from({ length: 65 }, (_, i) => mkPost(`${["Bo's log", "Cy's log"][i % 2]} ${own(i)}`, { authorName: i % 2 ? "Cy" : "Bo", origin: `https://blyg${++n}.example.com/`, at: T0 - 5_000_000 + i * 1000 }));
  return { stories, singles: [...ann, ...rest], ann };
}

const mk = (id: string, prov: ReturnType<typeof sorter>, at = T0): Device => {
  const d = device(id, id, prov, at);
  d.local.store = consented(d.local.store);
  return d;
};
const draw = (rec: EditionRec | null, d: Device, items: ReadingPost[]) => ({ rec, d, items });
void draw;
const namesDrawn = async (d: Device, items: ReadingPost[]): Promise<string[]> => {
  const info = await d.editions.open(items);
  const rec = await d.editions.current();
  return (recordSections(rec, info.grouped.clusters, info.grouped.mixed) ?? []).map((s) => s.name);
};

describe("B1/B2: a device that holds part of a group does not dissolve it", () => {
  it("B holds 2 of Ann's 3 posts and writes after an unrelated post: on A all three keep the group (C6)", async () => {
    const prov = sorter({ names: () => V1 });
    const fx = fixture();
    const all = [...fx.stories, ...fx.singles];
    const a = mk("devAaaa", prov);
    const b = mk("devBbbb", prov, T0 + 60_000);
    const ia = await a.editions.open(all);
    await a.write(ia.grouped.clusters, ia.grouped.mixed);
    const before = (await a.editions.current())?.postGroups ?? {};
    expect(Object.keys(before).sort()).toEqual(fx.ann.map((p) => p.remoteId).sort());
    ship(a, b);
    const fresh = mkPost(`Cy's log ${own(5000)}`, { authorName: "Cy", origin: "https://blyg-new.example.com/", at: T0 + 30_000 });
    const partial = [...fx.stories, ...fx.singles.filter((p) => p.remoteId !== fx.ann[2]?.remoteId), fresh];
    const ib = await b.editions.open(partial);
    const o = await b.write(ib.grouped.clusters, ib.grouped.mixed);
    expect(o.status).toBe("ok");
    ship(b, a);
    await a.editions.open(all);
    const after = (await a.editions.current())?.postGroups ?? {};
    expect(Object.keys(after).sort()).toEqual(fx.ann.map((p) => p.remoteId).sort());
    expect(new Set(Object.values(after)).size).toBe(1);
  });

  it("an intentional dissolve with every member held still clears (regression)", async () => {
    let spread = false;
    const prov = sorter({ names: () => V1, spreadAnn: () => spread });
    const fx = fixture();
    const all = [...fx.stories, ...fx.singles];
    const a = mk("devAaaa", prov);
    const ia = await a.editions.open(all);
    await a.write(ia.grouped.clusters, ia.grouped.mixed);
    expect(Object.keys((await a.editions.current())?.postGroups ?? {})).toHaveLength(3);
    spread = true; // the re-sort puts Ann's posts in different sections
    const ib = await a.editions.open(all);
    await a.write(ib.grouped.clusters, ib.grouped.mixed, { resort: true });
    expect((await a.editions.current())?.postGroups ?? {}).toEqual({});
  });
});

describe("B3: a re-sort that did not finish, or did not see everything, does not mix two sets of names", () => {
  it("route 1: a second batch that fails twice keeps the previous names and order, with a note", async () => {
    let cut = false;
    let names = V1;
    const prov = sorter({ names: () => names, cutAfterFirst: () => cut });
    const fx = fixture();
    const all = [...fx.stories, ...fx.singles];
    const d = mk("devAaaa", prov);
    const i1 = await d.editions.open(all);
    await d.write(i1.grouped.clusters, i1.grouped.mixed);
    expect((await d.editions.current())?.sections).toEqual(V1);
    names = V2;
    cut = true;
    prov.sections = 0;
    const i2 = await d.editions.open(all);
    const o = await d.write(i2.grouped.clusters, i2.grouped.mixed, { resort: true });
    expect(o.note ?? "").toContain("Re-sort incomplete; kept the previous sections");
    const rec = await d.editions.current();
    expect(rec?.sections).toEqual(V1);
    expect(await namesDrawn(d, all)).toEqual(V1);
  });

  it("route 2: a successful re-sort that saw half the singles leaves the other half's names alone and does not replace the order", async () => {
    let names = V1;
    const prov = sorter({ names: () => names });
    const fx = fixture();
    const all = [...fx.stories, ...fx.singles];
    const half = [...fx.stories, ...fx.singles.slice(0, 34)];
    const d = mk("devAaaa", prov);
    const i1 = await d.editions.open(all);
    await d.write(i1.grouped.clusters, i1.grouped.mixed);
    const was = { ...((await d.editions.current())?.postSections ?? {}) };
    names = V2;
    const i2 = await d.editions.open(half);
    await d.write(i2.grouped.clusters, i2.grouped.mixed, { resort: true });
    const rec = await d.editions.current();
    expect(rec?.sections).toEqual(V1);
    expect(rec?.postSections).toEqual(was);
    expect(await namesDrawn(d, all)).toEqual(V1);
    // Everything held again: the same re-sort now applies, one set of names.
    const i3 = await d.editions.open(all);
    await d.write(i3.grouped.clusters, i3.grouped.mixed, { resort: true });
    expect((await d.editions.current())?.sections).toEqual(V2);
    expect(await namesDrawn(d, all)).toEqual(V2);
  });
});

describe("B1: applyChange skips clears and replacements outside the coverage", () => {
  const rec = (over: Partial<EditionRec> = {}): EditionRec => ({ id: T0, createdAt: T0, n: 1, stories: [{ id: "7", posts: ["p1", "p2"], section: "Alpha" }], mixed: [], seen: { p1: 1, p2: 1, s1: 1, s2: 1, s3: 1 }, sections: ["Alpha"], postSections: { s1: "Alpha", s2: "Alpha", s3: "Alpha" }, postLines: { s1: "one", s2: "two", s3: "three" }, postGroups: { s1: "s1", s2: "s1", s3: "s1" }, ...over });
  const regs = (own: ReturnType<typeof emptyState>): string[] => Object.keys(own.regs).sort();

  it("a group register of a post the run did not see is neither cleared nor replaced; one it saw still is", () => {
    const base = rec();
    const next = rec({ postGroups: {}, postSections: { s1: "Beta" }, postLines: { s1: "uno" }, stories: [{ id: "7", posts: ["p1", "p2"], section: "Beta" }] });
    const open = emptyState(T0, "devBbbb", "", T0);
    applyChange(open, base, next, 5); // no coverage: as before
    expect(regs(open)).toEqual(expect.arrayContaining(["pGrp/s1", "pGrp/s2", "pGrp/s3"]));
    const own = emptyState(T0, "devBbbb", "", T0);
    applyChange(own, base, next, 5, "", new Set(["s1", "s2", "p1", "p2"]));
    expect(regs(own)).toContain("pGrp/s1");
    expect(regs(own)).toContain("pGrp/s2");
    expect(regs(own)).not.toContain("pGrp/s3");
    expect(regs(own)).not.toContain("pSec/s3");
    expect(own.regs["pSec/s1"]?.v).toBe("Beta");
  });

  it("a story whose members the run did not see keeps its section", () => {
    const base = rec();
    const next = rec({ stories: [{ id: "7", posts: ["p1", "p2"], section: "Beta" }] });
    const own = emptyState(T0, "devBbbb", "", T0);
    applyChange(own, base, next, 5, "", new Set(["s1"]));
    expect(regs(own)).not.toContain("sec/7");
    const seen = emptyState(T0, "devBbbb", "", T0);
    applyChange(seen, base, next, 5, "", new Set(["p1"]));
    expect(regs(seen)).toContain("sec/7");
  });
});

describe("B5: I2-writers shows the devices that paid on one edition", () => {
  it("two devices that both wrote the same edition (the key of the first had not arrived) show two writers", async () => {
    const prov = sorter({ names: () => V1 });
    const fx = fixture();
    const all = [...fx.stories, ...fx.singles];
    const a = mk("devAaaa", prov);
    const b = mk("devBbbb", prov, T0 + 60_000);
    const ia = await a.editions.open(all);
    await a.write(ia.grouped.clusters, ia.grouped.mixed);
    const ib = await b.editions.open(all); // nothing of A has arrived
    await b.write(ib.grouped.clusters, ib.grouped.mixed);
    ship(a, b);
    ship(b, a);
    await a.sync.load();
    const id = (await a.editions.current())?.id ?? 0;
    expect(a.sync.usageDevices(id).map((u) => u.device)).toEqual(["devAaaa", "devBbbb"]);
    const alone = mk("devCccc", prov);
    const ic = await alone.editions.open(all);
    await alone.write(ic.grouped.clusters, ic.grouped.mixed);
    expect(alone.sync.usageDevices((await alone.editions.current())?.id ?? 0).map((u) => u.device)).toEqual(["devCccc"]);
  });
});

