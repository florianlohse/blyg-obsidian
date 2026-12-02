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
import { finishCluster, prepareDocs } from "../../src/digest/cluster";
import { digestReport, type HostFacts, type PageFacts } from "../../src/digest/report";
import type { ReadingPost } from "../../src/studio/reading";

// "Copy a report": what the Daily holds and shows, as text to paste when something looks wrong. Counts, ids, section names, the model's headlines and the runs; never a post's
// text, an author's name, a request body or a key.
beforeEach(() => clearScrolls());
const T = Date.parse("2030-03-10T12:00:00Z");

const page = (over: Partial<PageFacts> = {}): PageFacts => ({
  listPosts: 180, refreshed: true, since: T - 29 * 3600_000, until: T, postCount: 180, added: 180, singles: 113, letters: 0, corrections: 1, retractions: 0, checking: false, viewingEarlier: false, aiOn: true,
  stories: [
    { id: "s1abc", held: 2, heldIds: ["p2", "p3"], fresh: 0, written: true, headline: "Harbour lanterns lit early", section: "Garden" },
    { id: "s2def", held: 3, heldIds: ["q1", "q2", "q3"], fresh: 1, written: false, headline: "", section: "" },
  ],
  sections: [{ name: "Garden", stories: 1, singles: 12, withLine: 10, groups: 1, groupIds: ["g1"] }],
  list: { ids: ["p2", "p3", "q1", "q2", "q3"], count: 180, cap: 200, oldestObservedAt: T - 20 * 3600_000, savedAt: T - 600_000, bytes: 150_000 },
  drawnLines: [], sync: { changeSeen: null, painted: T, paintedFrom: T },
  posts: { inWindow: 180, v1: 170, v2: 8, more: 2, read: 40, revisedOlderThanSince: 5, backlog: [{ blyg: "a1b2c3", older: 7 }], createdDays: [{ day: "2030-03-07", n: 0 }, { day: "2030-03-08", n: 0 }, { day: "2030-03-09", n: 0 }, { day: "2030-03-10", n: 0 }], createdOlder: 0, createdMissing: 0, createdAfterObserved: 0, perBlyg: [], burst: { hour: { blyg: "none", n: 0 }, day: { blyg: "none", n: 0 } }, correctionCandidates: 0, unreadV2Plus: 0, gaps: { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } } },
  ...over,
});
const host = (over: Partial<HostFacts> = {}): HostFacts => ({
  version: "1.2.3-dev.9", offsetMinutes: 120, key: { bytes: 51_200, cap: 200_000 },
  deviceLines: ["This device · via digest folder · newest edition 2030-03-10 · file 2030-03-10 11:59", "Another device a1b2 · via settings file · newest edition 2030-03-10 · file 2030-03-10 11:30"],
  settings: { useAi: true, autoWrite: true, time: "07:00", model: "test-model", host: "api.example.com" },
  consentAt: T - 86_400_000,
  record: {
    id: T - 5 * 3600_000, createdAt: T - 5 * 3600_000 + 60_000, singles: 113, singlesSectioned: 113, singlesLined: 100, singleIds: [], linedIds: [], groups: [], order: ["Garden", "Other"], auto: "", editor: "plain",
    stories: [
      { id: "s1abc", posts: ["p1", "p2", "p3"], textKey: "0123456789abcdefghij|4|test-model", textPosts: ["p1", "p2", "p3"], section: "Garden" },
      { id: "s2def", posts: ["q1", "q2", "q3"] },
      { id: "s9zzz", posts: ["z1", "z2"], textKey: "k9" },
    ],
  },
  runs: [{ at: T - 3600_000, status: "sent", model: "test-model", stories: 0, posts: 3, requests: 1, tokens: 2187, cost: 0.0003 }, { at: T - 7200_000, status: "failed", model: "test-model", stories: 0, posts: 0, note: "No AI key is set." }],
  ...over,
});

describe("the digest report text", () => {
  const text = digestReport(page(), host(), T);
  it("compares the page with the record: held of recorded, the missing ids, a story the page does not draw", () => {
    expect(text).toContain("s1abc · held 2 of 3 recorded · missing 1 (p1)");
    expect(text).toContain("s2def · held 3 of 3 recorded · missing 0");
    expect(text).toContain("In the record but not on the page (1): s9zzz (2 recorded, has text)");
    expect(text).toContain("drawn as the saved text");
    expect(text).toContain("drawn as the plain fallback");
    expect(text).toContain("new since the text 1");
  });
  it("tells what was drawn and decided: headline, sections, counts, window, list size", () => {
    expect(text).toContain('headline: "Harbour lanterns lit early"');
    expect(text).toContain("Garden (1 story, 12 singles, 10 with a line, 1 group)");
    expect(text).toContain("list on this device: 180 posts · a Refresh has answered on this page: yes");
    expect(text).toContain("posts on the page 180 · marked new 180 · stories 2 · single posts 113");
    expect(text).toContain("section order: Garden | Other");
    expect(text).toContain("build 1.2.3-dev.9");
  });
  it("lists the devices and the runs, without request bodies", () => {
    expect(text).toContain("Another device a1b2");
    expect(text).toContain("sent · test-model · 0 stories, 3 posts, 1 request, 2187 tokens, about $0.0003");
    expect(text).toContain("failed · test-model · 0 stories, 0 posts · No AI key is set.");
    expect(text).not.toContain("request 1 as sent");
  });
  it("says so when there is no list, no record and no device", () => {
    const t = digestReport(page({ listPosts: null, stories: [], sections: null }), host({ record: null, deviceLines: [], runs: [] }), T);
    expect(t).toContain("list on this device: none");
    expect(t).toContain("sections: none (plain page)");
    expect(t).toContain("Edition record, as this device reads it\n  none");
    expect(t).toContain("  none seen");
  });
  it("holds no post text, author name or key (only what the facts carry)", () => {
    expect(text).not.toMatch(/sk-|<post|author/i);
  });
});

const block = (t: string): string => t.slice(t.indexOf("Machine block"));

describe("the checks in the report", () => {
  const text = digestReport(page(), host(), T);
  it("prints a check line per invariant, readable and in the machine block", () => {
    expect(text).toContain("Checks");
    expect(text).toMatch(/^check I1-held (ok|fail) /m);
    expect(text).toMatch(/^check I1-cap /m);
    expect(text).toMatch(/^check I5-inputs fail missing=/m);
    expect(text).toMatch(/^check I6-sync ok /m);
  });
  it("prints the facts in key=value form: versions, backlog by hash, key size, list size, one time format", () => {
    const b = block(text);
    expect(b).toContain("facts: versions_v1=170");
    expect(b).toContain("facts: versions_v2=8");
    expect(b).toContain("facts: versions_more=2");
    expect(b).toContain("facts: versions_revised_older_than_since=5");
    expect(b).toContain("facts: backlog_a1b2c3=7");
    expect(b).toContain("facts: key_bytes=51200");
    expect(b).toContain("facts: key_cap=200000");
    expect(b).toContain("facts: list_bytes=150000");
    expect(b).toContain("facts: list_saved=2030-03-10 11:50Z");
    expect(text.split("\n")[0]).toContain("UTC+02:00");
  });
  it("names the editions the key carries and their registers, and whether it carries the current one (2/3 follow-ups)", () => {
    const rec = host().record;
    if (!rec) throw new Error("no record");
    const carried = digestReport(page(), host({ key: { bytes: 51_200, cap: 200_000, carries: [{ id: rec.id, registers: 812 }, { id: rec.id - 86_400_000, registers: 640 }] } }), T);
    const b = block(carried);
    expect(b).toContain("facts: key_editions=2");
    expect(b).toMatch(/facts: key_carries=2030-03-10 \d\d:\d\dZ registers=812, 2030-03-09 \d\d:\d\dZ registers=640/);
    expect(b).toContain("facts: key_has_current=yes");
    const without = block(digestReport(page(), host({ key: { bytes: 51_200, cap: 200_000, carries: [{ id: rec.id - 86_400_000, registers: 640 }] } }), T));
    expect(without).toContain("facts: key_has_current=no");
    const none = block(digestReport(page(), host({ key: { bytes: null, cap: 200_000 } }), T));
    expect(none).toContain("facts: key_editions=none");
    expect(none).toContain("facts: key_has_current=no");
  });
  it("carries catch_up=<n> in total and per blyg hash (2/3 follow-ups)", () => {
    const base = page();
    const withCatchUp = { ...base, posts: { ...base.posts, catchUp: [{ blyg: "a1b2c3", n: 318 }, { blyg: "d4e5f6", n: 2 }] } };
    const b = block(digestReport(withCatchUp, host(), T));
    expect(b).toContain("facts: catch_up=320");
    expect(b).toContain("facts: catch_up_a1b2c3=318");
    expect(b).toContain("facts: catch_up_d4e5f6=2");
    expect(block(digestReport(base, host(), T))).toContain("facts: catch_up=0");
  });
  it("carries the newest carried edition's own size (key diet)", () => {
    const rec = host().record;
    if (!rec) throw new Error("no record");
    const b = block(digestReport(page(), host({ key: { bytes: 30_000, cap: 200_000, carries: [{ id: rec.id - 86_400_000, registers: 9, bytes: 4_000 }, { id: rec.id, registers: 197, bytes: 26_000 }] } }), T));
    expect(b).toContain("facts: key_newest_bytes=26000");
    expect(block(digestReport(page(), host(), T))).toContain("facts: key_newest_bytes=none");
  });
  it("names the step the key was trimmed to (key ladder)", () => {
    expect(block(digestReport(page(), host({ key: { bytes: 90_000, cap: 200_000, trim: "lines" } }), T))).toContain("facts: key_trim=lines");
    expect(block(digestReport(page(), host({ key: { bytes: 90_000, cap: 200_000, trim: null } }), T))).toContain("facts: key_trim=none");
    expect(block(digestReport(page(), host(), T))).toContain("facts: key_trim=none");
  });
  it("5. two reports of the same state are byte-identical in the machine block, apart from the clock", () => {
    const later = digestReport(page(), host(), T + 90 * 60_000);
    expect(later.split("\n")[0]).not.toBe(text.split("\n")[0]);
    expect(block(later)).toBe(block(text));
  });
  it("6. a page with author names and post text in its sources carries neither into the report", () => {
    const p = page({ stories: [{ id: "s1abc", held: 1, heldIds: ["p2"], fresh: 0, written: true, headline: "Harbour lanterns lit early", section: "Garden" }] });
    const t = digestReport(p, host(), T);
    for (const secret of ["Ann", "Writer", "Harbour tide lantern festival", "https://one.example.com"]) expect(t).not.toContain(secret);
    expect(t).not.toContain("sub-");
  });
});

const p = (id: string, text: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: id.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(T - 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});

describe("the menu row", () => {
  it("hands the page's facts to the host: held ids, missing counts and the list size", async () => {
    const posts = [p("a1", "Harbour tide lantern festival tonight on the quay."), p("a2", "Harbour tide lantern reply from the quay.", { isReply: true, stubTarget: { origin: "https://one.example.com/", id: "a1".padEnd(26, "x") } })];
    const cluster = { ...(finishCluster(prepareDocs(posts)) as NonNullable<ReturnType<typeof finishCluster>>), id: "s1", missing: 1 };
    let got: PageFacts | null = null;
    const h: DigestHost = {
      loadList: () => Promise.resolve({ posts, mentions: [], savedAt: T }),
      edition: () => Promise.resolve({ id: T - 5 * 3600_000, since: T - 29 * 3600_000, until: T, grouped: { clusters: [cluster], mixed: [] } }),
      font: () => "serif",
      showFeed: () => Promise.resolve(),
      openPost: () => Promise.resolve(),
      openWeb: () => undefined,
      menu: { time: () => "07:00", pickTime: () => undefined, autoWrite: () => null, setAutoWrite: () => undefined, report: (f) => void (got = f) },
    };
    const view = new BlygDailyView({} as never, h);
    await view.onOpen();
    const root = (view as unknown as { contentEl: { all(): Array<{ cls: Set<string>; click(): void }> } }).contentEl;
    const row = root.all().find((e) => e.cls.has("blyg-menu-report"));
    expect(row).toBeDefined();
    row?.click();
    const f = got as PageFacts | null;
    expect(f?.listPosts).toBe(2);
    expect(f?.stories).toHaveLength(1);
    expect(f?.stories[0]?.id).toBe("s1");
    expect(f?.stories[0]?.heldIds).toHaveLength(2);
    expect(f?.postCount).toBe(2);
  });
});
