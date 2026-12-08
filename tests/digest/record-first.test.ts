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

import { BlygDailyView, forgetInputRead, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import { cachedStories, type EditionInfo } from "../../src/digest/editionHost";
import { autoDue } from "../../src/digest/autoWrite";
import { editorIdFor, withEditor } from "../../src/digest/editorRun";
import { cachedSections } from "../../src/digest/llm";
import { recordSections } from "../../src/digest/sectionRecord";
import type { InboundMention, ReadingPost } from "../../src/studio/reading";
import { FILL_SYSTEM_PROMPT } from "../../src/digest/sectionFill";
import { SECTIONS_ASSIGN_PROMPT } from "../../src/digest/sections";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import { digestChecks } from "../../src/digest/checks";
import { PostPool, type Coverage } from "../../src/digest/editionPosts";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import { recordFactsOf } from "../../src/digest/reportFacts";
import { device, mkPost, provider as harnessProvider, ship, T0, world, type Device } from "./sync-harness";

// Record-first page and write eligibility (#335). The edition's record decides what the page shows: a recorded story with saved text and at least one held member stays a story,
// a saved single line stays, and a write never rewrites a story because members are missing from this device's list. The page is the real BlygDailyView with fake elements,
// the devices are the in-memory ones of sync-harness.ts, the provider counts every request.
beforeEach(() => (clearScrolls(), forgetInputRead()));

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
  /** How many times the page asked the Studio to fetch (the Refresh's one call). */
  studioCalls(): number;
}
/** Today's page of `d`: opened on `list`; Refresh returns `refreshList`. The AI layer is wired as src/digest/register.ts does (cached texts, the record's sections, the real automatic claim, the real write). */
async function mount(d: Device, list: ReadingPost[], o: { refreshList?: ReadingPost[]; refreshMentions?: InboundMention[]; auto?: boolean; edition?: (read: () => Promise<EditionInfo>) => Promise<EditionInfo>; write?: (run: () => ReturnType<Device["write"]>) => ReturnType<Device["write"]>; pool?: PostPool; coverage?: Coverage | null } = {}): Promise<Mounted> {
  if (o.auto) d.local.store.consent = { host: "api.example.com", model: "test-model", at: T0 };
  const voice = async () => withEditor(d.llm, editorIdFor(await d.editions.current()));
  let got: PageFacts | null = null;
  let studioCalls = 0;
  const watchers: Array<() => void> = [];
  const host: DigestHost = {
    menu: { time: () => "07:00", pickTime: () => undefined, autoWrite: () => null, setAutoWrite: () => undefined, report: (f) => void (got = f) },
    watchSync: (fn) => (watchers.push(fn), () => undefined),
    loadList: () => Promise.resolve({ posts: list, mentions: [], savedAt: T0 }),
    ...(o.pool ? { retain: (posts: readonly ReadingPost[]) => (o.pool as PostPool).retain(posts) } : {}),
    ...(o.coverage !== undefined ? { coverage: () => Promise.resolve(o.coverage ?? null) } : {}),
    refresh: () => (studioCalls++, Promise.resolve({ ok: true as const, list: { posts: o.refreshList ?? list, mentions: o.refreshMentions ?? [] } })),
    edition: (posts) => (o.edition ? o.edition(() => d.editions.open(posts)) : d.editions.open(posts)),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    ai: {
      enabled: () => true,
      cached: async (c) => cachedStories(await voice(), await d.editions.current(), c),
      cachedSections: async (c, singles) => recordSections(await d.editions.current(), c, singles) ?? (await cachedSections(await voice(), c, singles)),
      autoOn: async () => o.auto === true,
      autoDue: async (c) => (o.auto === true ? d.editions.claimAuto((rec) => autoDue(SETTINGS, rec, d.local.store, c.length, true)) : false),
      write: (c, singles, opts) => (o.write ? o.write(() => d.write(c, singles, opts)) : d.write(c, singles, opts)),
    },
  };
  const view = new BlygDailyView({} as never, host);
  const internals = view as unknown as { working: boolean; busy: boolean; contentEl: El };
  (internals.contentEl as unknown as { isConnected: boolean }).isConnected = true; // the fake element has none; a real one is connected while the view is open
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
    studioCalls: () => studioCalls,
  };
}
/** The checks as the phone computes them: the page's facts from the view, the record as this device reads it. */
async function checksOf(m: Mounted, d: Device): Promise<Map<string, { verdict: string; detail: string }>> {
  const f = m.facts();
  const rec = recordFactsOf(await d.editions.current());
  const h = { record: rec, runs: [], key: { bytes: null, cap: 200_000 } } as unknown as HostFacts;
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
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("fail"); // the change is not drawn yet
    (m.view as unknown as { busy: boolean }).busy = false;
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
    expect(text).not.toMatch(/Writer\b|Ann\b|lantern|orchard|glacier/i);
    expect(text).toContain("check I1-held");
  });
});

// Adoption without restart (#186, increment 2): a change of another device that arrives while the page is busy is drawn once the page is free, from one more read. No Studio request, no polling.
/** A queue of gates: the n-th read of the edition waits for the n-th gate that was queued before it started. */
function gates() {
  const queue: Array<{ p: Promise<void>; open: () => void }> = [];
  const make = () => {
    let open!: () => void;
    const p = new Promise<void>((r) => (open = r));
    const g = { p, open };
    queue.push(g);
    return g;
  };
  return { make, next: () => queue.shift() };
}
const flush = async (n = 8): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
/** An edition read that counts itself and, when a gate is queued for it, waits after reading (the read has its answer; the paint comes later). */
function watched(g: ReturnType<typeof gates>) {
  const c = { reads: 0 };
  return { c, edition: async (read: () => Promise<EditionInfo>): Promise<EditionInfo> => {
    c.reads++;
    const r = await read();
    await g.next()?.p;
    return r;
  } };
}
const paints = (m: Mounted) => vi.spyOn(m.view as unknown as { render: (x: unknown) => void }, "render");

describe("the redraw drain: a change seen while the page is busy (C9)", () => {
  it("(1) a change during a Refresh is drawn once, after it: one more read, one more paint, the Studio asked once, I6-sync ok", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    const m = await mount(t.d, t.all, { edition: w.edition });
    const r0 = w.c.reads;
    const sent = t.prov.requests.length;
    const draw = paints(m);
    const hold = g.make();
    const done = m.view.refreshNow();
    await flush();
    m.changed(); // a file of another device arrived while the Refresh runs
    await flush();
    expect(w.c.reads).toBe(r0 + 1); // nothing is read for it yet
    hold.open();
    await done;
    await m.settled();
    await flush();
    expect(w.c.reads).toBe(r0 + 2); // the drain: one read
    expect(draw).toHaveBeenCalledTimes(2); // the Refresh's paint and the drain's
    expect(m.studioCalls()).toBe(1); // the Refresh's own; the drain asked nothing
    expect(t.prov.requests.length).toBe(sent);
    const f = m.facts();
    expect(f.sync.paintedFrom).not.toBeNull();
    expect((f.sync.paintedFrom ?? 0) > (f.sync.changeSeen ?? Infinity)).toBe(true);
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
  });

  it("(2) a change during a write waits for it, then is drawn once; the write's request count is not changed by the drain", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const m = await mount(t.d, t.all, { edition: w.edition, write: async (run) => (await wait, run()) });
    const r0 = w.c.reads;
    const draw = paints(m);
    void m.view.writeFromCommand(false);
    await flush();
    m.changed();
    m.changed();
    await flush();
    expect(w.c.reads).toBe(r0); // busy: no read, no paint
    expect(draw).not.toHaveBeenCalled();
    const sent = t.prov.requests.length;
    release();
    await m.settled();
    await flush();
    expect(w.c.reads).toBe(r0 + 1); // repeats coalesced: one drain
    expect(draw).toHaveBeenCalledTimes(2); // the write's paint and the drain's
    expect(t.prov.requests.length).toBe(sent); // the settled edition had nothing to ask; the drain added nothing
    expect(m.studioCalls()).toBe(0);
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
  });

  it("(3) three changes during a Refresh give one read and one paint after it", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    const m = await mount(t.d, t.all, { edition: w.edition });
    const r0 = w.c.reads;
    const draw = paints(m);
    const hold = g.make();
    const done = m.view.refreshNow();
    await flush();
    m.changed();
    m.changed();
    m.changed();
    hold.open();
    await done;
    await m.settled();
    await flush();
    expect(w.c.reads).toBe(r0 + 2);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("(4) closing before the page is free drops the change: no read, no paint", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    const m = await mount(t.d, t.all, { edition: w.edition });
    const r0 = w.c.reads;
    const draw = paints(m);
    const hold = g.make();
    const done = m.view.refreshNow();
    await flush();
    m.changed();
    await m.close();
    hold.open();
    await done;
    await flush();
    expect(w.c.reads).toBe(r0 + 1); // the Refresh's own read only
    expect(draw).not.toHaveBeenCalled();
    expect(m.studioCalls()).toBe(1);
  });

  it("(5) a newer change during the drained read gives a second read; the superseded read, finishing late, paints nothing", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    const m = await mount(t.d, t.all, { edition: w.edition });
    const r0 = w.c.reads;
    const draw = paints(m);
    const hold = g.make(); // the Refresh's read
    const done = m.view.refreshNow();
    await flush();
    m.changed(); // version 1 arrives while the Refresh runs
    const drained = g.make(); // the drained read waits
    hold.open();
    await done;
    await flush();
    expect(w.c.reads).toBe(r0 + 2); // the drained read has its answer and waits
    m.changed(); // version 2 arrives during it
    await flush();
    expect(w.c.reads).toBe(r0 + 3); // read again at once
    expect(draw).toHaveBeenCalledTimes(2); // the Refresh's paint and the newest read's
    drained.open(); // the old read finishes last
    await m.settled();
    await flush();
    expect(draw).toHaveBeenCalledTimes(2); // it painted nothing
    expect(m.studioCalls()).toBe(1);
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
  });

  it("(6) a Refresh whose read started before a change and finished after it: the facts say the paint is from before the change, until the drain draws again", async () => {
    const t = await written();
    const g = gates();
    const w = watched(g);
    const m = await mount(t.d, t.all, { edition: w.edition });
    const hold = g.make();
    const done = m.view.refreshNow();
    await flush();
    m.changed();
    const drained = g.make(); // keep the drain from finishing: the page is as the Refresh left it
    hold.open();
    await done;
    await flush();
    const f = m.facts();
    expect(f.sync.painted).not.toBeNull();
    expect((f.sync.painted ?? 0) > (f.sync.changeSeen ?? Infinity)).toBe(true); // drawn after the change was seen ...
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("fail"); // ... but from a read that began before it
    drained.open();
    await m.settled();
    await flush();
    expect((await checksOf(m, t.d)).get("I6-sync")?.verdict).toBe("ok");
  });
});

// The report's "why": the real view hands over where it drew each post, and the record's section/group of each, so a failing I1-lines or I3-groups can be explained per id.
describe("the report says why I1-lines fails (real view, real record)", () => {
  it("a settled edition passes and explains nothing; a lined single whose section is lost from the record fails and is explained", async () => {
    const t = await written();
    const m = await mount(t.d, t.all);
    const f = m.facts();
    const rec = recordFactsOf(await t.d.editions.current());
    expect(rec?.linedIds.length).toBeGreaterThan(0);
    expect(Object.keys(f.drawnWhere ?? {}).length).toBeGreaterThan(0);
    for (const id of rec?.linedIds ?? []) expect(f.drawnWhere?.[id]).toMatch(/^(section|group):/); // every lined single is drawn in a section (or its group)
    const ok = digestReport(f, { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, record: rec, runs: [], key: { bytes: null, cap: 200_000 } }, T0);
    expect(ok).not.toContain("Why the failing checks fail");
    await m.close();

    // lose one lined single's section from the record (what a merge of two devices' registers could leave)
    const victim = rec?.linedIds[0] ?? "";
    await t.d.editions.update((await t.d.editions.current())?.id ?? 0, (r) => ({ ...r, postSections: { ...(r.postSections ?? {}), [victim]: "" } }));
    const m2 = await mount(t.d, t.all);
    const f2 = m2.facts();
    const rec2 = recordFactsOf(await t.d.editions.current());
    const text = digestReport(f2, { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, record: rec2, runs: [], key: { bytes: null, cap: 200_000 } }, T0);
    expect(text).toMatch(/I1-lines: fail/);
    expect(text).toContain(`line-missing ${victim}: record_section=none`);
    expect(text).toMatch(new RegExp(`line-missing ${victim}: record_section=none record_group=\\S+ drawn_as=mixed`));
  });
});

describe("a recorded single the page leaves out on purpose (real view, real record)", () => {
  it("a post recorded by another device but outside this edition's creation-date window: no failed check, and the report says it is left out and why", async () => {
    const t = await written();
    const rec0 = await t.d.editions.current();
    const section = rec0?.sections?.[0] ?? "Other";
    const old = mkPost("An older remark that another device put into the record.", { at: T0 - 1_000_000, created: new Date(T0 - 5 * 86_400_000).toISOString() });
    await t.d.editions.update(rec0?.id ?? 0, (r) => ({ ...r, mixed: [...r.mixed, old.remoteId], seen: { ...r.seen, [old.remoteId]: T0 }, postSections: { ...(r.postSections ?? {}), [old.remoteId]: section }, postLines: { ...(r.postLines ?? {}), [old.remoteId]: "A line the other device wrote" } }));
    const m = await mount(t.d, [...t.all, old]);
    const f = m.facts();
    const rec = recordFactsOf(await t.d.editions.current());
    expect(rec?.singleIds).toContain(old.remoteId);
    expect(f.notLive?.[old.remoteId]).toBe("before-window");
    expect(f.liveIds).not.toContain(old.remoteId);
    const checks = await checksOf(m, t.d);
    expect(checks.get("I1-lines")?.verdict).toBe("ok");
    const host = { version: "x", offsetMinutes: 0, deviceLines: [], settings: { useAi: true, autoWrite: true, time: "07:00", model: "m", host: "h" }, consentAt: null, record: rec, runs: [], key: { bytes: null, cap: 200_000 } } as unknown as HostFacts;
    const text = digestReport(f, host, T0);
    expect(text).not.toContain("Why the failing checks fail");
    expect(text).toContain("Recorded posts the page leaves out (observation)");
    expect(text).toContain(`${old.remoteId}: before-window record_section=${section}`);
    expect(text).toContain("facts: record_left_out_before-window=1");
  });
});

// Increment 3b: no count limit on what is drawn. FRONT_PAGE_MAX limits what is asked of the model; a story with saved text is drawn as a story whatever its rank (no new request for it).
describe("stories beyond the front page keep their saved text on the page", () => {
  /** Twenty-five stories of two posts each (a lead and a reply), every one with its own words. */
  const manyStories = (): ReadingPost[] =>
    Array.from({ length: 25 }, (_, k) => {
      const lead = mkPost(`Zq${base26(k * 7 + 1)} ${base26(k * 7 + 2)} ${base26(k * 7 + 3)} topic ${base26(k * 7 + 4)} lead post of story ${k}.`, { at: T0 - 3_000_000 + k * 1000, authorName: `Writer ${base26(k)}` });
      return [lead, answers(lead, `Reply ${base26(k * 7 + 5)} ${base26(k * 7 + 6)} about ${base26(k * 7 + 1)}.`, T0 - 2_900_000 + k * 1000, `Bo ${k}`)];
    }).flat();

  it("1. 25 stories with saved text, 15 asked of the model: all 25 are drawn as stories and I1-cap is ok", async () => {
    const prov = provider();
    const d = device("A", "A", prov, T0);
    const posts = manyStories();
    const info = await d.editions.open(posts);
    expect(info.grouped.clusters).toHaveLength(25);
    await d.write(info.grouped.clusters.slice(0, 15), info.grouped.mixed); // a write is asked about 15 stories at most; the other ten were written on another day, when they ranked higher
    await d.write(info.grouped.clusters.slice(15), []);
    const rec = await d.editions.current();
    expect(rec?.stories.filter((x) => x.textKey)).toHaveLength(25);
    const sent = prov.requests.length;
    const m = await mount(d, posts);
    expect(headlines(m.root)).toHaveLength(25);
    const c = await checksOf(m, d);
    expect(c.get("I1-cap")).toMatchObject({ verdict: "ok", detail: "beyond=0 held=0 refreshed=no" });
    expect(c.get("I1-held")?.verdict).toBe("ok");
    expect(prov.requests.length).toBe(sent); // drawing them asks for nothing
    expect(m.facts().stories).toHaveLength(25);
  });
});

// Increment 3c: the edition keeps its inputs. The saved list holds the newest 200; the device's own file of retained posts holds the rest of the window.
describe("the edition keeps its inputs when the saved list holds only the newest 200", () => {
  const memory = () => {
    let file: string | null = null;
    return { read: async (): Promise<unknown> => (file === null ? null : (JSON.parse(file) as unknown)), write: async (t: string): Promise<void> => void (file = t) };
  };
  /** 350 single posts inside the window, newest first. */
  const busyDay = (): ReadingPost[] => Array.from({ length: 350 }, (_, i) => single(T0 - 600_000 - i * 60_000));

  it("6. a busy day: 350 posts in the window, the list holds 200: the edition holds all 350, I5-inputs is ok, 'N posts in this edition' is above 200", async () => {
    const prov = provider();
    const d = device("A", "A", prov, T0);
    const all = busyDay();
    const pool = new PostPool(memory(), () => T0);
    const first = await mount(d, all, { pool }); // the session in which the posts were read
    expect(first.facts().postCount).toBe(350);
    const cold = await mount(d, all.slice(0, 200), { pool }); // a restart: the saved list holds the newest 200
    expect(cold.facts().postCount).toBe(350);
    expect(cold.root.all().some((e) => /350 posts in this edition/.test(e.text))).toBe(true);
    const f = cold.facts();
    expect(f.retainedOnly).toBe(150);
    expect((await checksOf(cold, d)).get("I5-inputs")).toMatchObject({ verdict: "ok" });
    expect(f.list?.count).toBe(200); // the list is still the list; the edition is more
  });

  it("1. every way back to the Digest keeps the same 350: a cold start, a return from the Feed, a Refresh that read the newest 100 or 200, a new post on top", async () => {
    const prov = provider();
    const d = device("A", "A", prov, T0);
    const all = busyDay();
    const pool = new PostPool(memory(), () => T0);
    await mount(d, all, { pool });
    const fresh = single(T0 - 1000);
    for (const [name, list, want] of [["cold start", all.slice(0, 200), 350], ["return from the Feed", all.slice(0, 200), 350], ["a quick read of 100", all.slice(0, 100), 350], ["a full walk of 200", all.slice(0, 200), 350], ["a new post on top of 200", [fresh, ...all.slice(0, 199)], 351]] as const) {
      const m = await mount(d, [...list], { pool });
      expect(m.facts().postCount, name).toBe(want);
    }
  });

  it("the page says when older posts could not be loaded, and says nothing when the walk to the window's start finished", async () => {
    const d = device("A", "A", provider(), T0);
    const since = T0 - 29 * 3600_000;
    const done: Coverage = { since, at: T0, complete: true, ended: true, capped: false, interrupted: false, oldest: since - 1000 };
    const text = (m: Mounted): string[] => m.root.all().map((e) => e.text);
    expect(text(await mount(d, busyDay().slice(0, 20), { coverage: done })).some((t) => /Older posts not loaded/.test(t))).toBe(false);
    const cut = await mount(d, busyDay().slice(0, 20), { coverage: { ...done, complete: false, interrupted: true } });
    expect(text(cut).some((t) => /Older posts not loaded/.test(t))).toBe(true);
    expect(cut.facts().coverage).toBe("incomplete");
  });
});

describe("what is called new on the page", () => {
  it("only a post the Studio first saw after the previous read is new; an older one that merely joined the page (a walk back to the window's start) is not", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    try {
      const d = device("A", "A", provider(), T0 + 120_000);
      const list = Array.from({ length: 10 }, (_, i) => single(T0 - 2 * 3600_000 - i * 1000));
      const older = Array.from({ length: 3 }, (_, i) => single(T0 - 20 * 3600_000 - i * 1000)); // inside the window, observed long before the previous read
      const newer = single(T0 + 60_000);
      const m = await mount(d, list, { refreshList: [...list, ...older, newer] });
      expect(m.facts().added).toBe(0);
      await m.tap();
      expect(m.facts().postCount).toBe(14);
      expect(m.facts().added).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Feed and back (AI headlines and read state survive the round trip)", () => {
  const readSome = (posts: ReadingPost[], pick: (p: ReadingPost, i: number) => boolean): ReadingPost[] => posts.map((p, i) => (pick(p, i) ? { ...p, readVersion: p.version } : p));
  it("the same edition comes back with its headlines, with no new request, whether or not posts were read", async () => {
    const t = await written();
    const first = await mount(t.d, t.all);
    const want = drawn(first.root);
    expect(headlines(first.root)).toHaveLength(3);
    const sent = t.prov.requests.length;
    for (const [name, list] of [
      ["nothing read", t.all],
      ["some posts read", readSome(t.all, (_p, i) => i % 3 === 0)],
      ["every post of a story read", readSome(t.all, (p) => [t.aL.remoteId].includes(p.remoteId) || p.stubTarget?.id === t.aL.remoteId)],
      ["everything read", readSome(t.all, () => true)],
    ] as const) {
      await first.close(); // switching to the Feed closes the Daily's view ...
      const back = await mount(t.d, list); // ... and coming back opens a new one on the reader's list
      expect([...drawn(back.root)].sort(), name).toEqual([...want].sort());
    }
    expect(t.prov.requests.length).toBe(sent);
  });
  it("also when the Feed's list is the shorter saved one (the navigation-only trigger): the stories keep their texts through the edition's own posts", async () => {
    const t = await written();
    let file: string | null = null;
    const pool = new PostPool({ read: async () => (file === null ? null : (JSON.parse(file) as unknown)), write: async (x: string) => void (file = x) }, () => T0);
    const first = await mount(t.d, t.all, { pool });
    const want = headlines(first.root);
    expect(want).toHaveLength(3);
    const sent = t.prov.requests.length;
    for (const list of [t.newest, readSome(t.newest, (_p, i) => i % 2 === 0)]) {
      await first.close();
      const back = await mount(t.d, list, { pool });
      expect(headlines(back.root)).toEqual(want);
    }
    expect(t.prov.requests.length).toBe(sent);
  });
});

// An edition adopted from another device names a post this device's saved list was written too early to hold. Opening the Daily reads only the saved list, so the post stayed missing (I5-inputs
// failed, a letter that depends on it was absent) until a manual Refresh. One automatic list read, the Refresh's own, supplies it: no AI request, at most one read, no loop.
describe("an edition names a post this device's list does not hold (second device)", () => {
  const mention = (sourceId: string): InboundMention => ({ id: "m1", targetItemId: "own1", relation: "stub", status: "verified", hidden: false, sourceOrigin: null, sourceId, sourcePage: null, sourceAuthorName: "Bo", firstSeen: new Date(T0 - 3_600_000).toISOString() });
  /** Device A made and later updated the edition with `late` (a reply first seen after B's list was saved); B got A's files. */
  async function twoDevices() {
    const prov = provider();
    const a = device("A", "A", prov, T0);
    const b = device("B", "B", prov, T0);
    const lead = single(T0 - 5_000_000);
    const others = Array.from({ length: 4 }, (_, i) => single(T0 - 4_000_000 + i * 1000));
    const late = answers(lead, "A late reply to the lead post.", T0 - 60_000);
    const base = [lead, ...others];
    await a.editions.open(base);
    await a.editions.open([...base, late]);
    ship(a, b);
    return { prov, b, base, late, full: [...base, late] };
  }

  it("1. the second device opens on a list without the post: one automatic read brings it, the letter shows, I5-inputs is ok, no AI request", async () => {
    const t = await twoDevices();
    const sent = t.prov.requests.length;
    const m = await mount(t.b, t.base, { refreshList: t.full, refreshMentions: [mention(t.late.remoteId)], auto: true });
    expect(m.studioCalls()).toBe(1);
    expect(m.facts().postCount).toBe(t.full.length);
    expect(m.facts().letters).toBe(1);
    expect(m.facts().list?.ids).toContain(t.late.remoteId);
    expect((await checksOf(m, t.b)).get("I5-inputs")).toMatchObject({ verdict: "ok" });
    expect(t.prov.requests.length).toBe(sent);
  });

  it("2. the read cannot supply it: one read only, also after reopening, and the page stays as it was (no loop)", async () => {
    const t = await twoDevices();
    const m = await mount(t.b, t.base);
    expect(m.studioCalls()).toBe(1);
    const c = (await checksOf(m, t.b)).get("I5-inputs");
    expect(c?.verdict).toBe("fail");
    expect(c?.detail).toContain("missing=1");
    expect(c?.detail).toContain("coverage_is_walk_depth_not_these=none");
    const again = await mount(t.b, t.base); // a return from the Feed
    expect(again.studioCalls()).toBe(0);
  });

  it("3. offline: no read is tried", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    try {
      const t = await twoDevices();
      const m = await mount(t.b, t.base, { refreshList: t.full });
      expect(m.studioCalls()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("4. the device holds every post the edition names: no read", async () => {
    const t = await twoDevices();
    const m = await mount(t.b, t.full);
    expect(m.studioCalls()).toBe(0);
  });
});
