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

export async function mount(posts: ReadingPost[], section: { ids: number[]; posts: string[]; groups?: Array<{ id: string; posts: string[]; line: string }>; lines?: Record<string, string> }, markRead: (ps: ReadingPost[]) => void = () => undefined) {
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
    markRead: (ps) => (markRead(ps), ps.forEach((x) => { const l = live.find((y) => y.remoteId === x.remoteId); if (l) l.readVersion = 1; }), Promise.resolve({ ok: true })),
    markUnread: (ps) => (ps.forEach((x) => { const l = live.find((y) => y.remoteId === x.remoteId); if (l) l.readVersion = null; }), Promise.resolve({ ok: true })),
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
  const css = require("node:fs").readFileSync("styles.css", "utf8") as string;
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
