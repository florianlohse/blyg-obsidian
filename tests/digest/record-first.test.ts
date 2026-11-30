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
import { autoDue } from "../../src/digest/autoWrite";
import { editorIdFor, withEditor } from "../../src/digest/editorRun";
import { cachedSections } from "../../src/digest/llm";
import { recordSections } from "../../src/digest/sectionRecord";
import type { ReadingPost } from "../../src/studio/reading";
import { FILL_SYSTEM_PROMPT } from "../../src/digest/sectionFill";
import { SECTIONS_ASSIGN_PROMPT } from "../../src/digest/sections";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import { digestChecks } from "../../src/digest/checks";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import { recordFactsOf } from "../../src/digest/reportFacts";
import { device, mkPost, provider as harnessProvider, ship, T0, world, type Device } from "./sync-harness";

// Record-first page and write eligibility (#335). The edition's record decides what the page shows: a recorded story with saved text and at least one held member stays a story,
// a saved single line stays, and a write never rewrites a story because members are missing from this device's list. The page is the real BlygDailyView with fake elements,
// the devices are the in-memory ones of sync-harness.ts, the provider counts every request.
beforeEach(() => clearScrolls());

type El = { text: string; tag: string; cls: Set<string>; children: El[]; click(): void; all(): El[] };
const SETTINGS = { useAi: true, autoWrite: true, endpoint: "https://api.example.com/", dailyTokenCeiling: 0 };
/** The harness provider, which answers the first sorting and the stories, plus the two later requests of the sections pass: a line for a new single post, and lines and bylines to fill. Counts every request. */
function provider(): ReturnType<typeof harnessProvider> {
  const inner = harnessProvider();
  const wrap = (obj: unknown): RawResponse => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }], usage: { input_tokens: 100, output_tokens: 50 } }) });
  return {
    ...inner,
    transport: async (r: RawRequest): Promise<RawResponse> => {
      const b = JSON.parse(r.body ?? "") as { system?: string; messages: Array<{ content: string }> };
      const content = b.messages[0]?.content ?? "";
      const posts = [...content.matchAll(/<post id="(\d+)"(?: author="([^"]*)")?/g)].map((m) => ({ id: Number(m[1]), author: m[2] ?? "Ann" }));
      if (b.system === FILL_SYSTEM_PROMPT) {
        inner.requests.push(r);
        return wrap({ about: [...content.matchAll(/<section[^>]*>([^<]+)<\/section>/g)].map((m) => ({ name: m[1] ?? "", about: `About ${m[1] ?? ""}` })), lines: posts.map(({ id, author }) => ({ id, line: `${author} on thing ${id}` })) });
      }
      if (b.system === SECTIONS_ASSIGN_PROMPT) {
        inner.requests.push(r);
        return wrap({ sections: [{ name: "One", stories: [], posts: posts.map(({ id, author }) => ({ id, line: `${author} on thing ${id}` })) }] });
      }
      return inner.transport(r);
    },
  };
}
const base26 = (n: number): string => {
  let s = "";
  for (let k = 0; k < 6; k++, n = Math.floor(n / 26)) s = String.fromCharCode(97 + (n % 26)) + s;
  return s;
};
const idx = (() => {
  let k = 0;
  return () => ++k * 3;
})();
/** A post of its own: three words no other post shares, so it joins no story. */
const single = (at: number, over: Partial<ReadingPost> = {}): ReadingPost => {
  const n = idx();
  return mkPost(`${base26(n)} ${base26(n + 1)} ${base26(n + 2)}`, { at, authorName: `Writer ${base26(n)}`, ...over });
};
const answers = (lead: ReadingPost, text: string, at: number, who = "Bo"): ReadingPost =>
  mkPost(text, { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId }, authorName: who, at });

/** The text of what the page draws: story headlines and summaries, single lines, group headings. */
const drawn = (root: El): string[] => root.all().filter((e) => ["blyg-story-headline", "blyg-story-summary", "blyg-story-line", "blyg-group-headline"].some((c) => e.cls.has(c))).map((e) => e.text);
const headlines = (root: El): string[] => root.all().filter((e) => e.cls.has("blyg-story-headline") && !e.cls.has("blyg-group-headline")).map((e) => e.text);

interface Mounted {
  root: El;
  view: BlygDailyView;
  tap(): Promise<void>;
  settled(): Promise<void>;
  close(): Promise<void>;
  /** The page's facts, as "Copy a report" hands them over (the menu row). */
  facts(): PageFacts;
  /** A file of another device changed: what the host's watch tells the view. */
  changed(): void;
}
/** Today's page of `d`: opened on `list`; Refresh returns `refreshList`. The AI layer is wired as src/digest/register.ts does (cached texts, the record's sections, the real automatic claim, the real write). */
async function mount(d: Device, list: ReadingPost[], o: { refreshList?: ReadingPost[]; auto?: boolean } = {}): Promise<Mounted> {
  if (o.auto) d.local.store.consent = { host: "api.example.com", model: "test-model", at: T0 };
  const voice = async () => withEditor(d.llm, editorIdFor(await d.editions.current()));
  let got: PageFacts | null = null;
  const watchers: Array<() => void> = [];
  const host: DigestHost = {
    menu: { time: () => "07:00", pickTime: () => undefined, autoWrite: () => null, setAutoWrite: () => undefined, report: (f) => void (got = f) },
    watchSync: (fn) => (watchers.push(fn), () => undefined),
    loadList: () => Promise.resolve({ posts: list, mentions: [], savedAt: T0 }),
    refresh: () => Promise.resolve({ ok: true as const, list: { posts: o.refreshList ?? list, mentions: [] } }),
    edition: (posts) => d.editions.open(posts),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    ai: {
      enabled: () => true,
      cached: async (c) => cachedStories(await voice(), await d.editions.current(), c),
      cachedSections: async (c, singles) => recordSections(await d.editions.current(), c, singles) ?? (await cachedSections(await voice(), c, singles)),
      autoOn: async () => o.auto === true,
      autoDue: async (c) => (o.auto === true ? d.editions.claimAuto((rec) => autoDue(SETTINGS, rec, d.local.store, c.length)) : false),
      write: (c, singles, opts) => d.write(c, singles, opts),
    },
  };
  const view = new BlygDailyView({} as never, host);
  const internals = view as unknown as { working: boolean; busy: boolean; contentEl: El };
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 400 && (internals.working || internals.busy || i < 3); i++) await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  await view.onOpen();
  await settled();
  return {
    root: internals.contentEl,
    view,
    settled,
    tap: async () => {
      internals.contentEl.all().find((e) => e.cls.has("blyg-daily-refresh"))?.click();
      await settled();
    },
    close: () => view.onClose(),
    facts: () => {
      internals.contentEl.all().find((e) => e.cls.has("blyg-menu-report"))?.click();
      return got as PageFacts;
    },
    changed: () => watchers.forEach((f) => f()),
  };
}
/** The checks as the phone computes them: the page's facts from the view, the record as this device reads it. */
async function checksOf(m: Mounted, d: Device): Promise<Map<string, { verdict: string; detail: string }>> {
  const f = m.facts();
  const rec = recordFactsOf(await d.editions.current());
  const h = { record: rec, runs: [] } as unknown as HostFacts;
  return new Map(digestChecks(f, rec, f.list, h).map((c) => [c.id, c]));
}

/** A written edition: three stories (A with three posts, B and C with two) whose OLDEST members fall out of a short list, one single with a saved line, and plain posts. */
async function written() {
  const prov = provider();
  const d = device("A", "A", prov, T0);
  const old = T0 - 20_000_000;
  const aL = mkPost("Harbour lantern tide festival planned on the quay tonight.", { at: old, authorName: "Ann" });
  const a2 = answers(aL, "Lantern reply one from the quay.", T0 - 3_050_000);
  const a3 = answers(aL, "Lantern reply two, the tide table is out.", T0 - 3_000_000);
  const bL = mkPost("Orchard cider press opens for the season this week.", { at: old + 2000 });
  const b2 = answers(bL, "Cider reply from the orchard.", T0 - 2_900_000);
  const cL = mkPost("Glacier survey drone flights resume after the storm.", { at: T0 - 2_800_000 });
  const c2 = answers(cL, "Drone reply about the glacier.", T0 - 2_700_000);
  const note = mkPost("A short edition note about nothing in particular.", { at: T0 - 2_600_000, authorName: "Ann" });
  const fillers = Array.from({ length: 12 }, (_, i) => single(T0 - 2_500_000 + i * 1000));
  const all = [aL, a2, a3, bL, b2, cL, c2, note, ...fillers];
  // A settled edition: written until the provider has nothing left to be asked (the lines of the single posts come in later passes).
  for (let round = 0, before = -1; round < 6 && prov.requests.length !== before; round++) {
    before = prov.requests.length;
    const info = await d.editions.open(all);
    await d.write(info.grouped.clusters, info.grouped.mixed);
  }
  // What a device sees after the list window moved on: the newest posts only (A keeps one of three, B one of two, C both).
  const newest = all.filter((p) => Date.parse(p.observedAt) > T0 - 3_100_000);
  const story = (rec: Awaited<ReturnType<Device["editions"]["current"]>>, lead: ReadingPost) => rec?.stories.find((s) => s.posts.includes(lead.remoteId));
  return { prov, d, all, newest, aL, bL, cL, note, fillers, story };
}

describe("record-first page: Refresh and the write path (#335)", () => {
  it("(a) Refresh with no new post draws the same headlines and lines and sends nothing", async () => {
    const t = await written();
    const sent = t.prov.requests.length;
    const m = await mount(t.d, t.all, { refreshList: t.newest });
    const before = drawn(m.root);
    expect(headlines(m.root)).toHaveLength(3);
    await m.tap();
    expect(drawn(m.root)).toEqual(before);
    expect(t.prov.requests.length).toBe(sent);
  });

  it("(b) a page with no surviving story keeps the saved single line", async () => {
    const t = await written();
    const m = await mount(t.d, t.all, { refreshList: t.all.filter((p) => ![...t.all.slice(0, 7)].includes(p)) });
    const line = drawn(m.root).find((x) => /thing \d+/i.test(x));
    expect(line).toBeDefined();
    await m.tap();
    expect(drawn(m.root)).toContain(line);
    expect(drawn(m.root).some((x) => /^Headline/.test(x))).toBe(false); // the stories have no member here at all: nothing to attach a headline to (until the edition keeps its posts)
  });

  it("(c) one unrelated new post with automatic writing on: no story request, the story's text register unchanged", async () => {
    const t = await written();
    const rec0 = await t.d.editions.current();
    const keyA = t.story(rec0, t.aL)?.textKey;
    const postsA = t.story(rec0, t.aL)?.textPosts;
    expect(keyA).toBeDefined();
    const sent = t.prov.requests.length;
    const fresh = single(T0 - 1000);
    const m = await mount(t.d, t.all, { refreshList: [...t.newest, fresh], auto: true });
    const headA = headlines(m.root);
    await m.tap();
    const bodies = t.prov.requests.slice(sent).map((r) => r.body ?? "");
    expect(bodies.filter((b) => b.includes("<cluster id=")).length).toBe(0);
    expect(bodies.length).toBeLessThanOrEqual(1);
    const rec1 = await t.d.editions.current();
    expect(t.story(rec1, t.aL)?.textKey).toBe(keyA);
    expect(t.story(rec1, t.aL)?.textPosts).toEqual(postsA);
    expect(headlines(m.root)).toEqual(headA);
  });

  it("(d) a device holding 6 of 9 posts draws all four saved headlines and sends nothing", async () => {
    const prov = provider();
    const a = device("A", "A", prov, T0);
    const w = world();
    const info = await a.editions.open(w.items);
    await a.write(info.grouped.clusters, info.grouped.mixed);
    expect(headlines((await mount(a, w.items)).root)).toHaveLength(4);
    const b = device("B", "B", prov, T0);
    ship(a, b);
    const held = [w.items[0], w.items[1], w.items[2], w.items[4], w.items[6], w.items[8]] as ReadingPost[]; // story 1 whole, one member of each other story, the lone post
    const sent = prov.requests.length;
    const m = await mount(b, held, { auto: true });
    expect([...headlines(m.root)].sort()).toEqual(["Headline 1", "Headline 2", "Headline 3", "Headline 4"]);
    expect(headlines(m.root)).toHaveLength(4);
    expect(drawn(m.root).some((x) => /thing \d+/i.test(x))).toBe(true);
    expect(prov.requests.length).toBe(sent);
  });

  it("(e) write, then remount: the same text is drawn", async () => {
    const prov = provider();
    const d = device("A", "A", prov, T0);
    const w = world();
    const first = await mount(d, w.items, { auto: true });
    expect(prov.requests.length).toBeGreaterThan(0); // the automatic write ran on open
    const after = drawn(first.root);
    expect(headlines(first.root)).toHaveLength(4);
    await first.close();
    const again = await mount(d, w.items, { auto: true });
    expect(drawn(again.root)).toEqual(after);
  });

  it("(f) the checks: today's pass cases are ok on the real page (written edition, short list)", async () => {
    const t = await written();
    const m = await mount(t.d, t.all, { refreshList: t.newest });
    await m.tap();
    const c = await checksOf(m, t.d);
    expect(c.get("I1-held")?.verdict).toBe("ok");
    expect(c.get("I1-lines")?.verdict).toBe("ok");
    expect(c.get("I5-inputs")?.verdict).toBe("fail"); // the oldest members fell out of the short list
  });

  it("(g) a change of another device seen while the page is busy and never drawn: I6-sync fails; once drawn it is ok", async () => {
    const t = await written();
    const m = await mount(t.d, t.all);
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
    (m.view as unknown as { busy: boolean }).busy = true; // a write is running: the redraw for the change is skipped
    m.changed();
    await m.settled();
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("fail"); // must stay fail until increment 2
    (m.view as unknown as { busy: boolean }).busy = false;
    (m.root as unknown as { isConnected: boolean }).isConnected = true; // the fake element has none; a real one is connected while the view is open
    m.changed();
    await m.settled();
    await new Promise((r) => setTimeout(r, 100));
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
  });

  it("(h) the report of a real page carries no author name and no post text", async () => {
    const t = await written();
    const m = await mount(t.d, t.all);
    const f = m.facts();
    const rec = recordFactsOf(await t.d.editions.current());
    const text = digestReport(f, { version: "1", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, record: rec, runs: [], key: { bytes: null, cap: 200_000 } }, T0);
    expect(text).not.toMatch(/Writer|Ann\b|lantern|orchard|glacier/i);
    expect(text).toContain("check I1-held");
  });
});
