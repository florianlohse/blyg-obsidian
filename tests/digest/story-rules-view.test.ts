import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
  class FakeEl {
    cls = new Set<string>();
    text = "";
    children: FakeEl[] = [];
    handlers: Array<() => void> = [];
    constructor(public tag = "div") {}
    addClass(c: string) {
      this.cls.add(c);
    }
    toggleClass(c: string, on: boolean) {
      if (on) this.cls.add(c);
      else this.cls.delete(c);
    }
    attrs: Record<string, string> = {};
    setAttr(k: string, v: string) {
      this.attrs[k] = v;
    }
    removeAttribute(k: string) {
      delete this.attrs[k];
    }
    private make(tag: string, o?: { cls?: string; text?: string }) {
      const el = new FakeEl(tag);
      if (o?.cls) o.cls.split(" ").forEach((c) => el.cls.add(c));
      if (o?.text) el.text = o.text;
      this.children.push(el);
      return el;
    }
    createDiv(o?: { cls?: string; text?: string }) {
      return this.make("div", o);
    }
    createSpan(o?: { cls?: string; text?: string }) {
      return this.make("span", o);
    }
    createEl(tag: string, o?: { cls?: string; text?: string }) {
      return this.make(tag, o);
    }
    addEventListener(_t: string, fn: () => void) {
      this.handlers.push(fn);
    }
    click() {
      this.handlers.forEach((h) => h());
    }
    empty() {
      this.children = [];
    }
    all(): FakeEl[] {
      return [this, ...this.children.flatMap((c) => c.all())];
    }
  }
  class ItemView {
    contentEl = new FakeEl();
    constructor(public leaf: unknown) {}
  }
  return { ItemView, setIcon: (el: { attrs?: Record<string, string> }, n: string) => void (el.attrs ??= {}, el.attrs["data-icon"] = n) };
});

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import { cachedStories } from "../../src/digest/editionHost";
import { cachedSections } from "../../src/digest/llm";
import { editorIdFor, withEditor } from "../../src/digest/editorRun";
import { recordSections } from "../../src/digest/sectionRecord";
import { projectPast } from "../../src/digest/storyRules";
import type { PastEdition } from "../../src/digest/history";
import type { ReadingPost } from "../../src/studio/reading";
import type { PageFacts } from "../../src/digest/report";
import { digestChecks } from "../../src/digest/checks";
import { recordFactsOf } from "../../src/digest/reportFacts";
import type { HostFacts } from "../../src/digest/report";
import { device, mkPost, provider, T0 } from "./sync-harness";

// #364 (release 1.2.0, package A): switching the Story rules re-projects the SAVED edition at once: no Refresh, no request, the record untouched, and v1 returns exactly what was saved.
beforeEach(() => clearScrolls());

type El = { text: string; tag: string; cls: Set<string>; children: El[]; click(): void; all(): El[] };
const answers = (lead: ReadingPost, text: string, at: number): ReadingPost => mkPost(text, { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId }, at });
const headlines = (root: El): string[] => root.all().filter((e) => e.cls.has("blyg-story-headline") && !e.cls.has("blyg-group-headline")).map((e) => e.text);
const lines = (root: El): string[] => root.all().filter((e) => ["blyg-story-headline", "blyg-story-summary", "blyg-story-line"].some((c) => e.cls.has(c))).map((e) => e.text);

async function written() {
  const prov = provider();
  const d = device("A", "A", prov, T0);
  const aL = mkPost("Harbour lantern tide festival planned on the quay tonight.", { at: T0 - 3_100_000 });
  const a2 = answers(aL, "Lantern reply one from the quay.", T0 - 3_050_000);
  const a3 = answers(aL, "Lantern reply two, the tide table is out.", T0 - 3_000_000);
  const bL = mkPost("Orchard cider press opens for the season this week.", { at: T0 - 2_950_000 });
  const b2 = answers(bL, "Cider reply from the orchard.", T0 - 2_900_000);
  const cL = mkPost("Glacier survey drone flights resume after the storm.", { at: T0 - 2_800_000 });
  const c2 = answers(cL, "Drone reply about the glacier.", T0 - 2_700_000);
  const all = [aL, a2, a3, bL, b2, cL, c2];
  for (let round = 0, before = -1; round < 6 && prov.requests.length !== before; round++) {
    before = prov.requests.length;
    const info = await d.editions.open(all);
    await d.write(info.grouped.clusters, info.grouped.mixed);
  }
  return { prov, d, all };
}

async function mount(d: Awaited<ReturnType<typeof written>>["d"], list: ReadingPost[], past: PastEdition[] = []) {
  let rules: "v1" | "v2" = "v1";
  let got: PageFacts | null = null;
  const voice = async () => withEditor(d.llm, editorIdFor(await d.editions.current()));
  const host: DigestHost = {
    menu: { time: () => "07:00", pickTime: () => undefined, report: (f) => void (got = f), storyRules: () => rules },
    watchSync: () => () => undefined,
    loadList: () => Promise.resolve({ posts: list, mentions: [], savedAt: T0 }),
    history: () => Promise.resolve({ editions: past, capped: false }),
    refresh: () => Promise.resolve({ ok: true as const, list: { posts: list, mentions: [] } }),
    edition: (posts) => d.editions.open(posts),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    ai: {
      enabled: () => true,
      cached: async (c) => cachedStories(await voice(), await d.editions.current(), c),
      cachedSections: async (c, singles) => recordSections(await d.editions.current(), c, singles) ?? (await cachedSections(await voice(), c, singles)),
      autoOn: async () => false,
      autoDue: async () => false,
      write: (c, singles, opts) => d.write(c, singles, opts),
    },
  };
  const view = new BlygDailyView({} as never, host);
  const internals = view as unknown as { working: boolean; busy: boolean; contentEl: El; viewing: number | null; render(m: unknown): void; modelNow: unknown };
  (internals.contentEl as unknown as { isConnected: boolean }).isConnected = true;
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 400 && (internals.working || internals.busy || i < 3); i++) await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  };
  await view.onOpen();
  await settled();
  return {
    root: internals.contentEl,
    toggle: async () => {
      // (#449: the menu has no Story grouping row any more; the stored choice is flipped as a synced setting would be, and the page is made again as the row used to)
      rules = rules === "v2" ? "v1" : "v2";
      if (internals.viewing !== null) internals.render(internals.modelNow);
      await (view as unknown as { redrawSynced(): Promise<void> }).redrawSynced();
      await settled();
    },
    facts: () => {
      internals.contentEl.all().find((e) => e.cls.has("blyg-menu-report"))?.click();
      return got as unknown as PageFacts;
    },
    viewEarlier: (id: number) => {
      internals.viewing = id;
      internals.render(internals.modelNow);
    },
    rules: () => rules,
  };
}

describe("switching the Story rules re-projects the saved edition (#364)", () => {
  it("v2 at once shows only earned Stories, with no Refresh, no request and the record untouched; v1 returns the saved layout and text", async () => {
    const t = await written();
    const sent = t.prov.requests.length;
    const recBefore = JSON.stringify(await t.d.editions.current());
    const m = await mount(t.d, t.all);
    const saved = lines(m.root);
    expect(headlines(m.root)).toHaveLength(3);

    await m.toggle();
    expect(m.rules()).toBe("v2");
    expect(headlines(m.root)).toHaveLength(1); // the one chain of three is earned; the two pairs are not
    expect(m.root.all().filter((e) => e.cls.has("blyg-story-mixed")).length).toBeGreaterThanOrEqual(4); // every other post stays, as a single
    expect(t.prov.requests.length).toBe(sent);
    expect(JSON.stringify(await t.d.editions.current())).toBe(recBefore);
    const f = m.facts();
    const rec = recordFactsOf(await t.d.editions.current());
    const verdict = digestChecks(f, rec, f.list, { record: rec, runs: [], key: { bytes: null, cap: 200_000 } } as unknown as HostFacts).find((c) => c.id === "I10-rules");
    expect(verdict?.verdict).toBe("ok");

    await m.toggle();
    expect(m.rules()).toBe("v1");
    expect(lines(m.root)).toEqual(saved); // exactly the saved layout and text
    expect(t.prov.requests.length).toBe(sent);
    expect(JSON.stringify(await t.d.editions.current())).toBe(recBefore);
  });
});

const rec = (over: Partial<PastEdition> = {}): PastEdition => ({
  id: 1, at: 1, who: {},
  stories: [
    { headline: "Earned", summary: "s", posts: ["a", "b", "c"], newest: 3 },
    { headline: "Pair", summary: "s", posts: ["x", "y"], newest: 2 },
  ],
  singles: ["z"],
  sections: [{ name: "One", stories: [0, 1], posts: ["z"] }],
  ...over,
});

describe("a past edition under the rules (#364)", () => {
  const a = mkPost("a");
  const b = answers(a, "b", T0);
  const c = answers(b, "c", T0);
  const x = mkPost("x");
  const y = answers(x, "y", T0);
  const byId = new Map([a, b, c, x, y].map((p) => [p.remoteId, p]));
  const ids = (p: ReadingPost[]): string[] => p.map((q) => q.remoteId);
  const r = (): PastEdition => rec({ stories: [{ headline: "Earned", summary: "s", posts: ids([a, b, c]), newest: 3 }, { headline: "Pair", summary: "s", posts: ids([x, y]), newest: 2 }], sections: [{ name: "One", stories: [0, 1], posts: ["z"] }] });

  it("v1 is the record as written (the same object)", () => {
    const rr = r();
    expect(projectPast("v1", rr, byId)).toBe(rr);
  });
  it("v2 keeps the earned story, moves an unearned story's posts to the singles of its section, and remaps the section's story positions", () => {
    const rr = r();
    const before = JSON.stringify(rr);
    const p = projectPast("v2", rr, byId);
    expect(p.stories.map((s) => s.headline)).toEqual(["Earned"]);
    expect(p.sections?.[0]?.stories).toEqual([0]);
    expect(p.sections?.[0]?.posts).toEqual(["z", ...ids([x, y])]);
    expect(p.singles).toEqual(["z", ...ids([x, y])]);
    expect(JSON.stringify(rr)).toBe(before); // never writes
  });
  it("a post the reader no longer holds does not count against a story", () => {
    const rr = r();
    rr.stories[0]!.posts.push("gone");
    expect(projectPast("v2", rr, byId).stories.map((s) => s.headline)).toEqual(["Earned"]);
  });
  it("every post of the record is still accounted for", () => {
    const p = projectPast("v2", r(), byId);
    const all = new Set([...p.stories.flatMap((s) => s.posts), ...p.singles]);
    for (const id of [...ids([a, b, c, x, y]), "z"]) expect(all.has(id)).toBe(true);
  });
  it("the page, viewing an earlier edition, draws the projection under v2 and the record as written under v1", async () => {
    const t = await written();
    const rr: PastEdition = { id: 7, at: 7, who: {}, stories: [{ headline: "Earned", summary: "s", posts: t.all.slice(0, 3).map((p) => p.remoteId), newest: 3 }, { headline: "Pair", summary: "s", posts: t.all.slice(3, 5).map((p) => p.remoteId), newest: 2 }], singles: [], sections: null };
    const m = await mount(t.d, t.all, [rr]);
    m.viewEarlier(7);
    expect(headlines(m.root)).toEqual(["Earned", "Pair"]);
    await m.toggle();
    expect(headlines(m.root)).toEqual(["Earned"]);
    await m.toggle();
    expect(headlines(m.root)).toEqual(["Earned", "Pair"]);
  });
});
