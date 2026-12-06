import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { resetMarks } from "../../src/digest/markQueue";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { Written } from "../../src/digest/llm";
import type { ReadingPost } from "../../src/studio/reading";

// Daily editorial coherence: one order inside every section (Stories, then Groups, then single posts), and posts inside Stories and Groups drawn alike.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const id = (k: string): string => k.padEnd(26, "x");
const p = (k: string, text: string, h: number, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: id(k), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - h * 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Gia", authorUrl: null, sourceUrl: null, ...over,
});
export type El = { text: string; tag: string; cls: Set<string>; attrs: Record<string, string>; children: El[]; click(): void; all(): El[] };
const A = id("a");
const story = [
  p("a", "Shared topic about gardens and tomatoes in spring.", 5, { authorName: "Ann" }),
  p("b", "My tomatoes did badly this spring, sadly.", 4, { authorName: "Bo", isReply: true, stubTarget: { id: A } as never }),
  p("c", "Mine did well in the greenhouse this year.", 3, { authorName: "Cy", isReply: true, stubTarget: { id: A } as never }),
];
// Two more stories: with three, the two biggest form the lead block and the third is drawn inside its section.
const more = (k: string, topic: string, h: number): ReadingPost[] => [
  p(`${k}1`, `${topic} first post of a conversation, long enough.`, h, { authorName: `Ann${k}` }),
  p(`${k}2`, `${topic} reply one to the conversation above.`, h - 0.1, { authorName: `Bo${k}`, isReply: true, stubTarget: { id: id(`${k}1`) } as never }),
  p(`${k}3`, `${topic} reply two to the conversation above.`, h - 0.2, { authorName: `Cy${k}`, isReply: true, stubTarget: { id: id(`${k}1`) } as never }),
];
const group = [p("g1", "Seedlings went into the kitchen garden today.", 2.5), p("g2", "The first bean shoots are up already.", 2.4), p("g3", "Netting went over the bean rows against pigeons.", 2.3)];
const lone = [p("l1", "A lone post about the weather over the hills.", 1, { authorName: "Dee" }), p("l2", "Another lone post about a new bicycle bell.", 0.5, { authorName: "Eli" })];
const written: Written = { headline: "Gardens", summary: "Tomatoes.", model: "m", posts: 3 };

export async function mount(posts: ReadingPost[], section: { ids: number[]; posts: string[]; groups?: Array<{ id: string; posts: string[]; line: string }>; lines?: Record<string, string> }) {
  const ai: DigestHost["ai"] = {
    enabled: () => true,
    cached: async (c) => c.map(() => written),
    cachedSections: async () => [{ name: "Garden", ...section }],
    write: async () => ({ written: [], status: "ok" }),
  };
  const live = posts.map((x) => ({ ...x }));
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: live, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    ai,
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    markRead: () => Promise.resolve({ ok: true }),
    markUnread: () => Promise.resolve({ ok: true }),
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return { root: (view as unknown as { contentEl: El }).contentEl, live };
}
export const all = [...story, ...more("m", "Harbour boats", 5.5), ...more("n", "Library roof", 5.4), ...group, ...lone];
export const full = { ids: [0, 1, 2], posts: [...lone, ...group].map((x) => x.remoteId), groups: [{ id: id("g1"), posts: group.map((x) => x.remoteId), line: "Gia on the garden" }] };
beforeEach(() => {
  clearScrolls();
  resetMarks();
  vi.stubGlobal("window", { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
});

const kind = (e: El): string => (e.cls.has("blyg-story-group") ? "group" : e.cls.has("blyg-story") ? "story" : e.cls.has("blyg-story-mixed") ? "single" : "");
const section = (root: El): El => root.all().find((e) => e.cls.has("blyg-sections-section")) as El;
const order = (box: El): string[] => box.children.map(kind).filter(Boolean);

describe("#363: one order in every section", () => {
  it("Stories, then Groups, then single posts, even when a single is newer than the group's members", async () => {
    const { root } = await mount(all, full);
    expect(order(section(root))).toEqual(["story", "group", "single", "single"]);
  });
  it("a section without stories, or without groups, keeps the same relative order", async () => {
    const noStory = await mount([...group, ...lone], { ...full, ids: [] });
    expect(order(section(noStory.root))).toEqual(["group", "single", "single"]);
    const noGroup = await mount([...story, ...more("m", "Harbour boats", 5.5), ...more("n", "Library roof", 5.4), ...lone], { ids: [0, 1, 2], posts: lone.map((x) => x.remoteId) });
    expect(order(section(noGroup.root))).toEqual(["story", "single", "single"]);
  });
});

describe("#363: headline hierarchy in the style sheet", () => {
  const css = readFileSync("styles.css", "utf8");
  const size = (sel: RegExp): number => Number(sel.exec(css)?.[1]);
  it("a story's headline is larger than a group's, which is larger than a single post's", () => {
    const st = size(/\.blyg-story > button\.blyg-story-headline \{ font-size: calc\(var\(--font-text-size, 16px\) \* ([\d.]+)/);
    const gr = size(/\.blyg-story-group > button\.blyg-story-headline\.blyg-group-headline \{ font-size: calc\(var\(--font-text-size, 16px\) \* ([\d.]+)/);
    expect(st).toBeGreaterThan(gr);
    expect(gr).toBeGreaterThan(1.1); // above a single's line (the UI size)
  });
  it("a story's size does not depend on its place in the section (no larger first story), and a group never takes it", () => {
    expect(css).not.toMatch(/blyg-story\):not\(\.blyg-story \+ \.blyg-story\) > button\.blyg-story-headline/);
  });
});

describe("#362: posts inside Stories and Groups are drawn alike", () => {
  const unfold = (root: El, cls: string): El => {
    const pick = (): El => root.all().find((e) => e.cls.has("blyg-story") && (cls === "story" ? !e.cls.has("blyg-story-group") : e.cls.has(cls))) as El;
    pick().all().find((e) => e.cls.has("blyg-story-headline"))?.click();
    return pick();
  };
  const rows = (card: El): El[] => card.all().filter((e) => e.cls.has("blyg-daily-member"));
  const shape = (row: El): string[] => row.all().map((e) => `${e.tag}.${[...e.cls].filter((c) => /^blyg-(daily-who|daily-preview|story-line|story-by|mark)$/.test(c)).sort().join(".")}`).filter((x) => !x.endsWith("."));
  it("a group's posts have the author as headline and their own words under it, like a story's; no bold content line, no 'by' line", async () => {
    const { root } = await mount(all, { ...full, ids: [0, 1, 2], lines: { [id("g1")]: "Gia on seedlings", [id("g2")]: "Bean shoots" } });
    const group = root.all().find((e) => e.cls.has("blyg-story-group")) as El;
    group.all().find((e) => e.cls.has("blyg-group-headline"))?.click();
    const g = root.all().find((e) => e.cls.has("blyg-story-group")) as El;
    expect(rows(g)).toHaveLength(3);
    expect(g.all().filter((e) => e.cls.has("blyg-story-line") || e.cls.has("blyg-story-by"))).toHaveLength(0);
    for (const r of rows(g)) expect(r.all().filter((e) => e.cls.has("blyg-daily-who"))).toHaveLength(1);
    // a saved line is reused as the words under the name (nothing new is asked for), with the post's own first words as the honest fallback
    const previews = rows(g).map((r) => (r.all().find((e) => e.cls.has("blyg-daily-preview")) as El).text);
    expect(previews).toContain("Seedlings");
    expect(previews.some((t) => t.startsWith("Netting went over"))).toBe(true);
  });
  it("a story's posts and a group's posts have the same row shape", async () => {
    const { root } = await mount(all, full);
    const st = unfold(root, "story");
    const g = unfold(root, "blyg-story-group");
    expect(rows(st).length).toBeGreaterThan(0);
    expect(shape(rows(g)[0] as El)).toEqual(shape(rows(st)[0] as El));
  });
});

describe("#188: one quiet read indicator per item", () => {
  const marks = (e: El): El[] => e.all().filter((x) => x.cls.has("blyg-readmark"));
  const own = (e: El): El[] => e.children.filter((x) => x.cls.has("blyg-readmark")); // the card's own mark, not its posts'
  const card = (root: El, group: boolean): El => root.all().find((e) => e.cls.has("blyg-story") && e.cls.has("blyg-story-group") === group) as El;
  const single = (root: El): El => root.all().find((e) => e.cls.has("blyg-story-mixed")) as El;
  const stateOf = (m: El | undefined): string => m?.attrs["data-state"] ?? "";
  const open = (root: El, group: boolean): El => (card(root, group).all().find((e) => e.cls.has("blyg-story-headline"))?.click(), card(root, group));
  const toggle = (row: El): void => (row.all().find((e) => e.tag === "button" && e.cls.has("blyg-mark")) as El).click();
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

  it("a story, a group and a single post each carry exactly one indicator of their own, with a name for a screen reader that does not rest on colour", async () => {
    const { root } = await mount(all, full);
    for (const item of [card(root, false), card(root, true)]) {
      expect(own(item)).toHaveLength(1);
      expect(own(item)[0]?.attrs["role"]).toBe("img");
      expect(own(item)[0]?.attrs["aria-label"]).toMatch(/unread/i);
    }
    expect(marks(single(root))).toHaveLength(1);
    expect(stateOf(marks(single(root))[0])).toBe("unread");
    expect(marks(card(root, false))).toHaveLength(1); // folded: nothing doubled
  });
  it("the glyph of a single post lies inside its toggle button: one mark, not a mark and a toggle", async () => {
    const { root } = await mount(all, full);
    const btn = single(root).all().find((e) => e.tag === "button" && e.cls.has("blyg-mark")) as El;
    expect(marks(btn)).toHaveLength(1);
    expect(marks(btn)[0]?.attrs["aria-hidden"]).toBe("true"); // the button names itself ("Mark read"); the glyph is not read twice
    expect(btn.attrs["aria-pressed"]).toBe("false");
  });
  it("a story goes unread, partial, read as its posts are read, and back to partial; the new-post marker keeps following", async () => {
    const { root, live } = await mount(all, full);
    const st = open(root, false);
    const rows = (): El[] => card(root, false).all().filter((e) => e.cls.has("blyg-daily-member"));
    expect(stateOf(own(st)[0])).toBe("unread");
    toggle(rows()[0] as El);
    expect(stateOf(own(card(root, false))[0])).toBe("partial");
    expect(own(card(root, false))[0]?.attrs["aria-label"]).toMatch(/partly read.*1 of 3/i);
    expect(stateOf(marks(rows()[0] as El)[0])).toBe("read");
    expect(stateOf(marks(rows()[1] as El)[0])).toBe("unread");
    toggle(rows()[1] as El);
    toggle(rows()[2] as El);
    expect(stateOf(own(card(root, false))[0])).toBe("read");
    expect(card(root, false).cls.has("blyg-is-read")).toBe(true);
    await settle();
    toggle(rows()[2] as El); // back
    await settle();
    expect(stateOf(own(card(root, false))[0])).toBe("partial");
    expect(live.filter((x) => x.readVersion !== null).length).toBeGreaterThan(0);
  });
  it("a group follows its posts too, and a reopened page draws the partial state from the list", async () => {
    const first = await mount(all, full);
    open(first.root, true);
    toggle(card(first.root, true).all().find((e) => e.cls.has("blyg-daily-member")) as El);
    expect(stateOf(own(card(first.root, true))[0])).toBe("partial");
    const again = await mount(all.map((x) => (x.remoteId === id("g1") ? { ...x, readVersion: 1 } : x)), full);
    expect(stateOf(own(card(again.root, true))[0])).toBe("partial");
    expect(own(card(again.root, true))).toHaveLength(1);
  });
  it("a single post shows read and unread by its own toggle's glyph, once", async () => {
    const { root } = await mount(all, full);
    toggle(single(root));
    expect(marks(single(root))).toHaveLength(1);
    expect(stateOf(marks(single(root))[0])).toBe("read");
    expect(single(root).all().find((e) => e.tag === "button" && e.cls.has("blyg-mark"))?.attrs["aria-pressed"]).toBe("true");
  });
});

describe("#188: the style sheet", () => {
  const css = readFileSync("styles.css", "utf8");
  it("no leading disc is put before a headline any more; size and weight are variables; the target stays at 44px", () => {
    expect(css).not.toMatch(/blyg-story-headline::before/);
    expect(css).not.toMatch(/blyg-story-line::before/);
    for (const v of ["--blyg-readmark-size", "--blyg-readmark-ring", "--blyg-readmark-check"]) expect(css).toContain(`${v}:`);
    expect(css).toMatch(/button\.blyg-mark \{[^}]*min-width: 44px[^}]*min-height: 44px/);
  });
});

// #330 / #331 / #328: Letters first, a legible Contents, one catch-all section. Presentation only: the edition's record and section names are not changed.
type Sec = { name: string; ids: number[]; posts: string[] };
async function mountMany(posts: ReadingPost[], sections: Sec[], mentions: unknown[] = []): Promise<{ root: El; sections: Sec[] }> {
  const ai: DigestHost["ai"] = {
    enabled: () => true,
    cached: async (c) => c.map(() => written),
    cachedSections: async () => sections,
    write: async () => ({ written: [], status: "ok" }),
  };
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: posts.map((x) => ({ ...x })), mentions: mentions as never[], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    ai,
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    markRead: () => Promise.resolve({ ok: true }),
    markUnread: () => Promise.resolve({ ok: true }),
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return { root: (view as unknown as { contentEl: El }).contentEl, sections };
}
const stories3 = [...story, ...more("m", "Harbour boats", 5.5), ...more("n", "Library roof", 5.4)];
const TOPICS: Record<string, string> = { x1: "Mushrooms grow quietly under old oak trees.", x2: "Trains were late again today for everyone.", x3: "A bakery opened near the quiet canal.", x4: "Kayaks drifted slowly beneath the stone bridge.", x5: "Violins rehearsed inside the empty chapel." };
const loose = (k: string, h: number): ReadingPost => p(k, TOPICS[k] ?? "Unrelated words.", h, { authorName: `Au${k}` });
const heads = (root: El): string[] => root.all().filter((e) => e.tag === "h3").map((e) => e.text);
const tocRows = (root: El): Array<[string, string]> => {
  const names = root.all().filter((e) => e.cls.has("blyg-toc-name")).map((e) => e.text);
  const counts = root.all().filter((e) => e.cls.has("blyg-toc-count")).map((e) => e.text);
  return names.map((n, i): [string, string] => [n, counts[i] ?? ""]);
};
const at = (root: El, pred: (e: El) => boolean): number => root.all().findIndex(pred);
const mention = { id: "m1", targetItemId: id("a"), relation: "stub", status: "verified", hidden: false, sourceOrigin: null, sourceId: null, sourcePage: null, sourceAuthorName: "Sam", firstSeen: new Date(NOW - 2 * 3600_000).toISOString() };

describe("#330: Letters sit directly below the masthead, above Contents", () => {
  it("with sections: Letters, then Contents, then Top stories; the letter keeps its text and opens as before", async () => {
    const { root } = await mountMany([...stories3, ...lone], [{ name: "Garden", ids: [0, 1, 2], posts: lone.map((x) => x.remoteId) }], [mention]);
    const letters = at(root, (e) => e.tag === "h3" && e.text === "Letters");
    const toc = at(root, (e) => e.cls.has("blyg-toc"));
    const top = at(root, (e) => e.tag === "h3" && e.text === "Top stories");
    expect(letters).toBeGreaterThan(-1);
    expect(letters).toBeLessThan(toc);
    expect(toc).toBeLessThan(top);
    expect(heads(root).filter((h) => h === "Letters")).toHaveLength(1);
    expect(root.all().some((e) => e.text.startsWith("Sam "))).toBe(true);
  });
  it("on the plain page too; without letters nothing changes", async () => {
    const plain = await mountMany([...stories3.slice(0, 6), ...lone], [], [mention]);
    expect(at(plain.root, (e) => e.tag === "h3" && e.text === "Letters")).toBeLessThan(at(plain.root, (e) => e.tag === "h3" && e.text === "Top stories"));
    const none = await mountMany([...stories3, ...lone], [{ name: "Garden", ids: [0, 1, 2], posts: [] }]);
    expect(heads(none.root)).not.toContain("Letters");
  });
  it("the style sheet gives the Letters block its own quiet look, with no new headline size", () => {
    const css = readFileSync("styles.css", "utf8");
    expect(css).toMatch(/\.blyg-letters \{[^}]*background/);
    expect(css).not.toMatch(/\.blyg-letters h3 \{[^}]*font-size: calc\(var\(--font-text-size, 16px\) \* [2-9]/);
  });
});

describe("#331: Contents reads as a navigational overview", () => {
  const css = readFileSync("styles.css", "utf8");
  const LONG = "A very long section name about gardens, harbours, libraries and the weather over the hills";
  it("has a visible title (also when there are few sections), and a long label is kept whole in its row", async () => {
    const { root } = await mountMany([...stories3, ...lone], [{ name: LONG, ids: [0, 1, 2], posts: lone.map((x) => x.remoteId) }]);
    expect(root.all().filter((e) => e.cls.has("blyg-toc-title")).map((e) => e.text)).toEqual(["Contents"]);
    expect(tocRows(root).map(([n]) => n)).toContain(LONG);
  });
  it("rows are 44px tall and the name wraps (no clipping, no nowrap) while the count stays on one line", () => {
    expect(css).toMatch(/button\.blyg-daily-link\.blyg-toc-row \{[^}]*min-height: 44px/);
    // #331: a fine dotted leader to the count, and no rule between the rows.
    expect(css).toMatch(/\.blyg-toc-leader \{[^}]*border-bottom: 1px dotted/);
    expect(css.match(/button\.blyg-daily-link\.blyg-toc-row \{[^}]*\}/)?.[0] ?? "").not.toMatch(/border-bottom/);
    expect(css).toMatch(/\.blyg-toc-name \{[^}]*overflow-wrap: anywhere/);
    expect(css).not.toMatch(/\.blyg-toc-name \{[^}]*(nowrap|text-overflow)/);
    expect(css).toMatch(/\.blyg-toc-title \{[^}]*font-size: var\(--font-ui-medium\)/);
  });
  it("each entry's count is the posts drawn under its heading; together they are every post once", async () => {
    const singles = [loose("x1", 1), loose("x2", 1.1), loose("x3", 1.2)];
    const { root } = await mountMany([...stories3, ...singles], [{ name: "Garden", ids: [0, 1, 2], posts: [singles[0]!.remoteId] }]);
    const rows = tocRows(root);
    expect(rows).toEqual([["Top stories", "6 items"], ["Garden", "4 items"], ["Other posts", "2 items"]]);
    expect(rows.reduce((k, [, c]) => k + Number.parseInt(c, 10), 0)).toBe(stories3.length + singles.length);
  });
});

describe("#328: one catch-all section", () => {
  const singles = [loose("x1", 1), loose("x2", 1.1), loose("x3", 1.2), loose("x4", 1.3), loose("x5", 1.4)];
  const secs = (): Sec[] => [
    { name: "Garden", ids: [0, 1, 2], posts: [] },
    { name: "Other", ids: [], posts: [singles[0]!.remoteId] },
    { name: "Others", ids: [], posts: [singles[1]!.remoteId] },
    { name: "Mixed bag", ids: [], posts: [singles[2]!.remoteId] },
  ]; // x4 and x5 are in no section
  it("Other, Others, Mixed bag and the posts no section holds are one heading, one Contents entry, every post once", async () => {
    const { root, sections } = await mountMany([...stories3, ...singles], secs());
    expect(heads(root).filter((h) => /other|mixed/i.test(h))).toEqual(["Other posts"]);
    expect(tocRows(root).filter(([n]) => /other|mixed/i.test(n))).toEqual([["Other posts", "5 items"]]);
    expect(tocRows(root).map(([n]) => n)).toEqual(heads(root));
    expect(root.all().filter((e) => e.cls.has("blyg-story-mixed"))).toHaveLength(5);
    expect(tocRows(root).reduce((k, [, c]) => k + Number.parseInt(c, 10), 0)).toBe(stories3.length + singles.length);
    expect(heads(root).at(-1)).toBe("Other posts"); // last, as "Other" always was
    expect(sections.map((s) => s.name)).toEqual(["Garden", "Other", "Others", "Mixed bag"]); // the synced record keeps its own names
  });
  it("a story no section holds joins the same heading", async () => {
    const { root } = await mountMany([...stories3, ...singles], [{ name: "Garden", ids: [0, 1], posts: [] }, { name: "Other", ids: [], posts: [singles[0]!.remoteId] }]);
    expect(tocRows(root)).toEqual([["Top stories", "6 items"], ["Other posts", "8 items"]]); // the third story (3), the single in Other (1), the four in no section
  });
  it("no empty catch-all: when every post has a section there is no such heading", async () => {
    const { root } = await mountMany([...stories3, ...singles.slice(0, 2)], [{ name: "Garden", ids: [0, 1, 2], posts: singles.slice(0, 2).map((x) => x.remoteId) }]);
    expect(heads(root).filter((h) => /other|mixed/i.test(h))).toEqual([]);
  });
});
