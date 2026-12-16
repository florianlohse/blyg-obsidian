import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
  class FakeEl {
    cls = new Set<string>();
    text = "";
    children: FakeEl[] = [];
    handlers: Array<() => void> = [];
    constructor(public tag = "div") {}
    get textContent(): string {
      return this.text;
    }
    set textContent(v: string) {
      this.text = v;
    }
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
import { resetMarks } from "../../src/digest/markQueue";
import { clearScrolls } from "../../src/digest/scrollMemory";

beforeEach(() => clearScrolls());
import type { Written } from "../../src/digest/llm";
import type { ReadingPost } from "../../src/studio/reading";

const NOW = Date.parse("2030-03-10T12:00:00Z");
const evil = `<img src=x onerror=alert(1)> & <b>bold</b>`;
const p = (over: Partial<ReadingPost>): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: "a".repeat(26), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: "<p>Hello there, a long enough sentence.</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; tag: string; click(): void; all(): El[]; contentEl?: unknown };

async function mount(list: Awaited<ReturnType<DigestHost["loadList"]>>, ai?: DigestHost["ai"], extra: Partial<DigestHost> = {}) {
  const opened: string[] = [];
  const leaves: unknown[] = [];
  const host: DigestHost = {
    loadList: () => Promise.resolve(list),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    ...(ai ? { ai } : {}),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: (post, leaf) => Promise.resolve(void (opened.push(post.remoteId), leaves.push(leaf))),
    openWeb: () => undefined,
    ...extra,
  };
  const leaf = { id: "leaf" };
  const view = new BlygDailyView(leaf as never, host);
  await view.onOpen();
  const root = (view as unknown as { contentEl: El }).contentEl;
  return { root, opened, leaves, leaf, view };
}

describe("the Daily view", () => {
  it("shows foreign text as text only", async () => {
    const { root } = await mount({ posts: [p({ contentHtml: `<p>${evil.replace(/</g, "&lt;").replace(/>/g, "&gt;")} is the headline here.</p>`, authorName: "Ann" })], mentions: [], savedAt: NOW });
    const texts = root.all().map((e) => e.text).join("\n");
    expect(texts).toContain("<img src=x onerror=alert(1)>");
    expect(texts).toContain("Top stories");
    expect(root.all().every((e) => ["div", "h1", "h3", "button", "details", "summary", "p", "span"].includes(e.tag))).toBe(true); // no element is made from the post's markup
    expect((root as unknown as { cls: Set<string> }).cls.has("is-font-serif")).toBe(true); // the type follows the reader's font
  });
  it("opens a single post from the Mixed bag, in this leaf", async () => {
    const { root, opened, leaves, leaf } = await mount({ posts: [p({})], mentions: [], savedAt: NOW });
    root.all().find((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-story-line"))?.click(); // the row's bold content line
    expect(opened).toEqual(["a".repeat(26)]);
    expect(leaves).toEqual([leaf]);
  });
  it("says so when there is no saved list", async () => {
    const { root } = await mount(null);
    expect(root.all().some((e) => e.text.includes("no saved list"))).toBe(true);
  });
  it("unfolds a story into previews and has no Web button", async () => {
    const a = p({ remoteId: "a".repeat(26), contentHtml: "<p>Shared topic about gardens and tomatoes in spring.</p>", authorName: "Ann" });
    const b = p({ remoteId: "b".repeat(26), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: "<p>My tomatoes did badly this spring, sadly.</p>", authorName: "Bo" });
    const { root, opened } = await mount({ posts: [a, b], mentions: [], savedAt: NOW });
    root.all().find((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-daily-headline"))?.click();
    const texts = root.all().map((e) => e.text);
    expect(texts).toContain("Bo (reply)");
    expect(texts.some((t) => t.startsWith("My tomatoes did badly"))).toBe(true);
    expect(texts).not.toContain("Web");
    root.all().find((e) => e.text === "Bo (reply)")?.click();
    expect(opened).toEqual(["b".repeat(26)]);
  });
  it("puts single posts in the Mixed bag and says so when no story has several posts", async () => {
    const { root } = await mount({ posts: [p({ authorName: "Ann" })], mentions: [], savedAt: NOW });
    const texts = root.all().map((e) => e.text);
    expect(texts).toContain("No stories with several posts yet.");
    expect(texts).toContain("Mixed bag");
    expect(texts).toContain("by Ann");
    expect(texts).toContain("How this is grouped");
    expect(texts.some((t) => /\bgroups?\b/i.test(t))).toBe(false);
  });
  it("lists stories on the front page and the rest of the posts below, with the 15-story cap", async () => {
    const words = ["alpha", "beta", "gamma", "delta", "kappa", "sigma", "omega", "theta", "iota", "zeta", "eta", "rho", "tau", "phi", "chi", "psi", "nu"];
    const posts = words.flatMap((w, i) => {
      const a = p({ remoteId: `a${i}`.padEnd(26, "x"), contentHtml: `<p>Wholly distinct ${w} subject only here.</p>`, authorName: "Ann" });
      return [a, p({ remoteId: `b${i}`.padEnd(26, "x"), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: `<p>Reply ${w}.</p>`, authorName: "Bo" })];
    });
    const { root } = await mount({ posts: [...posts, p({ remoteId: "z".repeat(26), contentHtml: "<p>A lone post nobody answers at all.</p>", authorName: "Cy" })], mentions: [], savedAt: NOW });
    expect(root.all().filter((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-story")).length).toBe(15);
    expect(root.all().some((e) => /^2 more stories \(4 posts\)/.test(e.text))).toBe(true);
    expect(root.all().some((e) => e.text === "Mixed bag")).toBe(true);
  });
  it("sets each headline in the reader's font", async () => {
    const a = p({ remoteId: "a".repeat(26), contentHtml: "<p>Shared topic about gardens and tomatoes in spring.</p>", authorName: "Ann" });
    const b = p({ remoteId: "b".repeat(26), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: "<p>My tomatoes did badly this spring.</p>", authorName: "Bo" });
    const { root } = await mount({ posts: [a, b], mentions: [], savedAt: NOW });
    const h = root.all().find((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-story-headline")) as unknown as { cls: Set<string> };
    expect(h.cls.has("blyg-story-font-serif")).toBe(true); // the test host's font() is "serif"
    expect(root.all().some((e) => e.text === "2 posts in 1 blyg · by Ann, Bo" || e.text.startsWith("2 posts in 1 blyg · by Ann, Bo"))).toBe(true);
  });
  it("dims posts already read, and marks a story's new posts with +N and a quiet highlight", async () => {
    const a = p({ remoteId: "a".repeat(26), contentHtml: "<p>Shared topic about gardens and tomatoes in spring.</p>", authorName: "Ann", readVersion: 1 });
    const b = p({ remoteId: "b".repeat(26), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: "<p>My tomatoes did badly this spring.</p>", authorName: "Bo" });
    const lone = p({ remoteId: "z".repeat(26), contentHtml: "<p>A lone post nobody answers at all.</p>", authorName: "Cy", readVersion: 1 });
    const ai: DigestHost["ai"] = { enabled: () => true, cached: async () => [{ headline: "Gardens", summary: "Tomatoes.", model: "m", posts: 1, fresh: [b.remoteId] }], write: async () => ({ written: [], status: "ok" }) };
    const { root } = await mount({ posts: [a, b, lone], mentions: [], savedAt: NOW }, ai);
    const cls = (e: unknown): Set<string> => (e as { cls: Set<string> }).cls;
    expect(root.all().some((e) => e.text === " +1 new post")).toBe(true);
    root.all().find((e) => cls(e).has("blyg-daily-headline"))?.click();
    const rows = root.all().filter((e) => cls(e).has("blyg-daily-member"));
    expect(rows.filter((r) => cls(r).has("blyg-is-new"))).toHaveLength(1);
    expect(rows.filter((r) => cls(r).has("blyg-is-read"))).toHaveLength(1); // Ann's post was read; Bo's was not
    expect(root.all().filter((e) => cls(e).has("blyg-story-mixed") && cls(e).has("blyg-is-read"))).toHaveLength(1); // the lone post, read
  });
  it("the Write command with nothing to send says so in the meta line, and there is no Write button in the page", async () => {
    const ai: DigestHost["ai"] = { enabled: () => true, cached: async () => [], write: async () => ({ written: [], status: "nothing-to-send" }) };
    const { root, view } = await mount({ posts: [p({ authorName: "Ann" })], mentions: [], savedAt: NOW }, ai);
    expect(root.all().some((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-story-write"))).toBe(false);
    await view.writeFromCommand(false);
    const after = root.all();
    expect(after.some((e) => e.text.includes("Nothing to write. 1 single post is not part of a story, so no story text is written for it."))).toBe(true);
    expect(after.some((e) => e.text === "Writing the texts…")).toBe(false);
  });
  it("has no HTML sink in the view or the digest code", () => {
    for (const f of ["src/ui/DigestView.ts", "src/digest/register.ts", "src/digest/daily.ts", "src/digest/cluster.ts", "src/digest/stable.ts", "src/digest/editionHost.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|sanitizeHTMLToDom|createEl\([^)]*\bhtml\b/);
    }
  });
});

describe("the Daily view with sections that hold single posts", () => {
  const cls = (e: unknown): Set<string> => (e as { cls: Set<string> }).cls;
  const words = ["alpha", "beta", "gamma", "delta"];
  const storyPosts = words.flatMap((w, i) => {
    const a = p({ remoteId: `a${i}`.padEnd(26, "x"), contentHtml: `<p>Wholly distinct ${w} subject only here.</p>`, authorName: "Ann" });
    return [a, p({ remoteId: `b${i}`.padEnd(26, "x"), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: `<p>Reply ${w}.</p>`, authorName: "Bo" })];
  });
  const lone = [["Cy", "Mushrooms grow quietly under old oak trees."], ["Di", "Trains between cities were delayed again."], ["Ed", "Violin practice requires patient evenings."]].map(([who, text], i) => p({ remoteId: `z${i}`.padEnd(26, "x"), contentHtml: `<p>${text} And a second sentence.</p>`, authorName: who }));
  const written = (i: number): Written => ({ headline: `Story ${i}`, summary: `Summary ${i}.`, model: "m", posts: 2 });
  const list = { posts: [...storyPosts, ...lone], mentions: [], savedAt: NOW };

  it("draws each section's stories first, then its single posts; the one catch-all section holds only the unplaced; a single post opens in the reader", async () => {
    const ai: DigestHost["ai"] = {
      enabled: () => true,
      cached: async (c) => c.map((_, i) => written(i)),
      cachedSections: async (_c, singles) => [
        { name: "Garden", ids: [2], posts: [singles[0]!.remoteId] },
        { name: "Town", ids: [0, 1, 3], posts: [singles[1]!.remoteId] },
      ],
      write: async () => ({ written: [], status: "ok" }),
    };
    const { root, opened } = await mount(list, ai);
    const all = root.all().map((e) => e.text);
    const texts = all.slice(root.all().findIndex((e) => e.tag === "h3" && e.text === "Top stories")); // the table of contents above the page also names the sections (tested below)
    const at = (t: string): number => texts.indexOf(t);
    const garden = at("Garden");
    const town = at("Town");
    const mixed = at("Other posts");
    expect(garden).toBeGreaterThan(-1);
    expect(town).toBeGreaterThan(garden);
    expect(mixed).toBeGreaterThan(town);
    // inside "Town": its non-lead story (index 3) and then its single post, before the Mixed bag
    const townPart = texts.slice(town, mixed);
    expect(townPart.indexOf("Story 3")).toBeGreaterThan(-1);
    expect(townPart.some((t) => /^by (Di|Cy|Ed)$/.test(t))).toBe(true);
    expect(townPart.findIndex((t) => t === "Story 3")).toBeLessThan(townPart.findIndex((t) => /^by (Di|Cy|Ed)$/.test(t)));
    // exactly one single post is left in the Mixed bag
    const mixedRows = root.all().filter((e) => cls(e).has("blyg-story-mixed"));
    expect(mixedRows).toHaveLength(3); // two in sections, one in the Mixed bag
    const bag = texts.slice(mixed).filter((t) => /^by (Cy|Di|Ed)$/.test(t));
    expect(bag).toHaveLength(1);
    // a section row opens the post like every entry
    root.all().filter((e) => cls(e).has("blyg-story-line"))[0]?.click();
    expect(opened).toHaveLength(1);
  });
  it("with the AI off the plain Mixed bag holds every single post and no section is drawn", async () => {
    const { root } = await mount(list);
    const texts = root.all().map((e) => e.text);
    expect(texts).toContain("Mixed bag");
    expect(texts).not.toContain("Garden");
    expect(texts.filter((t) => /^by (Cy|Di|Ed)$/.test(t))).toHaveLength(3);
    expect(texts).not.toContain("Re-sort sections");
  });
  it("a section the page cannot match is cleaned: unknown numbers and posts dropped, a story no section holds goes to Other", async () => {
    const ai: DigestHost["ai"] = {
      enabled: () => true,
      cached: async (c) => c.map((_, i) => written(i)),
      cachedSections: async () => [{ name: "Garden", ids: [2, 99], posts: ["nobody".padEnd(26, "x")] }],
      write: async () => ({ written: [], status: "ok" }),
    };
    const { root } = await mount(list, ai);
    const texts = root.all().map((e) => e.text);
    expect(texts).toContain("Other posts");
    expect(texts).not.toContain("Mixed bag");
    expect(texts.filter((t) => /^by (Cy|Di|Ed)$/.test(t))).toHaveLength(3); // all still drawn, once, in the one catch-all
  });
  it("the Re-sort command asks for a full sort; the plain Write command does not", async () => {
    const calls: Array<{ resort?: boolean } | undefined> = [];
    const ai: DigestHost["ai"] = {
      enabled: () => true,
      cached: async (c) => c.map((_, i) => written(i)),
      cachedSections: async () => [{ name: "Garden", ids: [0, 1, 2, 3] }],
      write: async (c, _s, opts) => (calls.push(opts), { written: c.map((_, i) => written(i)), sections: [{ name: "Garden", ids: [0, 1, 2, 3] }], status: "ok" }),
    };
    const { view } = await mount(list, ai);
    await view.writeFromCommand(false);
    await view.writeFromCommand(true);
    expect(calls.map((c) => c?.resort === true)).toEqual([false, true]);
  });
});

describe("#242: refresh the current edition", () => {
  const labels = (root: El): string[] => root.all().filter((e) => (e as unknown as { cls: Set<string> }).cls.has("blyg-menurow-label")).map((e) => e.text);
  const written = (i: number): Written => ({ headline: `Story ${i}`, summary: `Summary ${i}.`, model: "m", posts: 2 });
  const list = { posts: ["Cy", "Di", "Ed", "Fy"].map((who, i) => p({ remoteId: `q${i}`.padEnd(26, "x"), contentHtml: `<p>Distinct subject number ${i} is described here at some length.</p>`, authorName: who })), mentions: [], savedAt: NOW };
  const mkAi = (calls: Array<{ resort?: boolean; auto?: boolean } | undefined>, on = true): NonNullable<DigestHost["ai"]> => ({
    enabled: () => on,
    cached: async (c) => c.map((_, i) => written(i)),
    cachedSections: async () => [{ name: "Garden", ids: [0, 1, 2, 3] }],
    write: async (c, _s, opts) => (calls.push(opts), { written: c.map((_, i) => written(i)), sections: [{ name: "Garden", ids: [0, 1, 2, 3] }], status: "ok" }),
  });
  const menu = { time: () => "07:00", pickTime: () => undefined };
  it("reads the Studio once, then asks for one full manual sort of the same edition: never an automatic write", async () => {
    const calls: Array<{ resort?: boolean; auto?: boolean } | undefined> = [];
    const reads: string[] = [];
    const refresh: DigestHost["refresh"] = () => (reads.push("read"), Promise.resolve({ ok: true, list: { posts: list.posts, mentions: [] } }));
    const { view, root } = await mount(list, mkAi(calls), { menu, refresh });
    expect(labels(root)).toContain("Refresh and re-sort this edition");
    await view.refreshEdition();
    expect(reads).toEqual(["read"]);
    expect(calls).toEqual([{ resort: true }]); // a full sort, not flagged automatic: the manual path shows its estimate first
  });
  it("is not offered with the AI layer off, and does nothing there", async () => {
    const calls: Array<{ resort?: boolean; auto?: boolean } | undefined> = [];
    const reads: string[] = [];
    const refresh: DigestHost["refresh"] = () => (reads.push("read"), Promise.resolve({ ok: true, list: { posts: list.posts, mentions: [] } }));
    const { view, root } = await mount(list, mkAi(calls, false), { menu, refresh });
    expect(labels(root)).not.toContain("Refresh and re-sort this edition");
    await view.refreshEdition();
    expect(reads).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("the Daily view with a same-author group in a section (layout C)", () => {
  const cls = (e: unknown): Set<string> => (e as { cls: Set<string> }).cls;
  const has = (e: unknown, c: string): boolean => cls(e).has(c);
  const words = ["alpha", "beta", "gamma", "delta"];
  const storyPosts = words.flatMap((w, i) => {
    const a = p({ remoteId: `a${i}`.padEnd(26, "x"), contentHtml: `<p>Wholly distinct ${w} subject only here.</p>`, authorName: "Ann" });
    return [a, p({ remoteId: `b${i}`.padEnd(26, "x"), isReply: true, stubTarget: { id: a.remoteId } as never, contentHtml: `<p>Reply ${w}.</p>`, authorName: "Bo" })];
  });
  const id = (k: string): string => k.padEnd(26, "x");
  const gia = [["g1", "Seedlings went into the kitchen garden today.", 5], ["g2", "The first bean shoots are up already.", 4], ["g3", "Netting went over the bean rows against pigeons.", 3], ["g4", "A recipe for plum cake from the old book.", 2]].map(([k, text, h]) =>
    p({ remoteId: id(k as string), contentHtml: `<p>${text}</p>`, authorName: "Gia", observedAt: new Date(NOW - (h as number) * 3600_000).toISOString() }));
  const hal = p({ remoteId: id("h1"), contentHtml: "<p>Trains between cities were delayed again.</p>", authorName: "Hal" });
  const list = () => ({ posts: [...storyPosts, ...gia.map((g) => ({ ...g })), hal], mentions: [], savedAt: NOW });
  const written = (i: number): Written => ({ headline: `Story ${i}`, summary: `Summary ${i}.`, model: "m", posts: 2 });
  const ai = (members: string[], line = "Gia on her kitchen garden"): DigestHost["ai"] => ({
    enabled: () => true,
    cached: async (c) => c.map((_, i) => written(i)),
    cachedSections: async () => [
      { name: "Garden", ids: [2], posts: [id("g1"), id("g2"), id("g3"), id("g4")], groups: [{ id: id("g1"), posts: members, line }] },
      { name: "Town", ids: [0, 1, 3], posts: [id("h1")] },
    ],
    write: async () => ({ written: [], status: "ok" }),
  });
  const card = (root: El): El => root.all().find((e) => has(e, "blyg-story-group")) as El;
  const marking = { markRead: () => Promise.resolve({ ok: true }), markUnread: () => Promise.resolve({ ok: true }) } as Partial<DigestHost>;
  beforeEach(() => {
    vi.stubGlobal("window", { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) }); // the mark queue's pause between two marks
    resetMarks();
  });
  const members3 = [id("g1"), id("g2"), id("g3")];
  const button = (root: El, label: string): El | undefined => root.all().find((e) => e.tag === "button" && (e.text === label || (e as unknown as { attrs: Record<string, string> }).attrs["aria-label"] === label));

  it("draws a story-like card, folded: the model's line as the heading, 'N posts by Author · K unread', no member rows; an ungrouped post of the same author keeps its 'by'", async () => {
    const { root } = await mount(list(), ai(members3));
    const g = card(root);
    expect(g).toBeDefined();
    const title = g.all().find((e) => has(e, "blyg-group-headline")) as El;
    expect(title.text).toBe("Gia on her kitchen garden");
    expect(title.tag).toBe("button");
    expect(g.all().map((e) => e.text)).toContain("3 posts by Gia \u00b7 3 unread");
    expect(g.all().some((e) => has(e, "blyg-story-more") && e.text === "+")).toBe(true);
    expect(g.all().filter((e) => has(e, "blyg-story-mixed"))).toHaveLength(0); // folded
    expect(root.all().filter((e) => e.text === "by Gia")).toHaveLength(1); // the fourth post, an ordinary row
  });
  it("a group with no line and nothing to take a heading from (no saved lines, no keywords) is headed by the author's name", async () => {
    const bare = { posts: [...storyPosts, ...gia.map((g, i) => ({ ...g, contentHtml: `<p>${i}${i}</p>` })), hal], mentions: [], savedAt: NOW };
    const { root } = await mount(bare, ai(members3, ""));
    const g = card(root);
    expect((g.all().find((e) => has(e, "blyg-group-headline")) as El).text).toBe("Gia");
    expect(g.all().map((e) => e.text)).toContain("3 posts \u00b7 3 unread");
  });
  it("unfolds on a tap on the heading or the +: the members are the ordinary rows without 'by', each opens on its own, and Mark group read ends the list", async () => {
    const { root, opened } = await mount(list(), ai(members3), marking);
    (card(root).all().find((e) => has(e, "blyg-group-headline")) as El).click();
    const g = card(root);
    const rows = g.all().filter((e) => has(e, "blyg-daily-member")); // #362: the same rows as a story's posts
    expect(rows).toHaveLength(3);
    expect(g.all().map((e) => e.text).filter((t) => t === "by Gia")).toEqual([]); // the author is in the meta line
    const list3 = g.all().find((e) => has(e, "blyg-daily-members")) as unknown as { children: El[] };
    expect(list3.children.at(-1)!.all().some((e) => e.text === "Mark group read")).toBe(true);
    g.all().filter((e) => has(e, "blyg-daily-who"))[0]?.click();
    expect(opened).toHaveLength(1);
    expect(members3).toContain(opened[0]);
    // the + folds it again
    g.all().find((e) => has(e, "blyg-story-more"))!.click();
    expect(card(root).all().filter((e) => has(e, "blyg-story-mixed"))).toHaveLength(0);
  });
  it("Mark group read marks every unread member (one request each) and the group takes the read look; the meta line and the button follow", async () => {
    const marked: string[] = [];
    const { root } = await mount(list(), ai(members3), { markRead: (post) => (marked.push(post.remoteId), Promise.resolve({ ok: true })), markUnread: () => Promise.resolve({ ok: true }) });
    (card(root).all().find((e) => has(e, "blyg-story-more")) as El).click();
    button(root, "Mark group read")!.click();
    await vi.waitFor(() => expect(marked).toEqual([id("g3"), id("g2"), id("g1")]), { timeout: 4000 }); // one request each, 400 ms apart, in the order the rows are drawn (newest first)
    expect(has(card(root), "blyg-is-read")).toBe(true);
    expect(card(root).all().map((e) => e.text)).toContain("3 posts by Gia \u00b7 read");
    expect(button(root, "Mark group unread")).toBeDefined();
    expect(button(root, "Mark group read")).toBeUndefined();
  });
  it("remembers that it was unfolded when the page is drawn again (Back from a post)", async () => {
    const first = await mount(list(), ai(members3));
    (card(first.root).all().find((e) => has(e, "blyg-story-more")) as El).click();
    const again = await mount(list(), ai(members3));
    expect(card(again.root).all().filter((e) => has(e, "blyg-daily-member"))).toHaveLength(3);
  });
  it("a group that lost members (fewer than three of them on the page) is drawn as ordinary rows", async () => {
    const { root } = await mount(list(), ai([id("g1"), id("g2"), id("gone")]));
    expect(root.all().some((e) => has(e, "blyg-story-group"))).toBe(false);
    expect(root.all().filter((e) => e.text === "by Gia")).toHaveLength(4);
  });
  it("with the AI off no group is drawn: the same posts are single rows in the Mixed bag", async () => {
    const { root } = await mount(list());
    expect(root.all().some((e) => has(e, "blyg-story-group"))).toBe(false);
    expect(root.all().filter((e) => e.text === "by Gia")).toHaveLength(4);
  });
});
