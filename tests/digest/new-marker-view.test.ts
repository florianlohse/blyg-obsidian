import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { resetMarks } from "../../src/digest/markQueue";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { Written } from "../../src/digest/llm";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 1 (b)/(c): a story's "+N new posts" counts only members first seen after its text (the record decides, `Written.fresh`), only while they are unread, and follows the read marks.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const p = (over: Partial<ReadingPost>): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: "a".repeat(26), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: "<p>Hello there, a long enough sentence.</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; tag: string; cls: Set<string>; click(): void; all(): El[] };
const A = "a".repeat(26);
const B = "b".repeat(26);
const C = "c".repeat(26);
const members = (read: string[] = []): ReadingPost[] => [
  p({ remoteId: A, contentHtml: "<p>Shared topic about gardens and tomatoes in spring.</p>", authorName: "Ann", readVersion: 1 }),
  p({ remoteId: B, isReply: true, stubTarget: { id: A } as never, contentHtml: "<p>My tomatoes did badly this spring, sadly.</p>", authorName: "Bo", readVersion: read.includes(B) ? 1 : null }),
  p({ remoteId: C, isReply: true, stubTarget: { id: A } as never, contentHtml: "<p>Mine did well in the greenhouse this year.</p>", authorName: "Cy", readVersion: read.includes(C) ? 1 : null }),
];
const written = (fresh: string[]): Written => ({ headline: "Gardens", summary: "Tomatoes.", model: "m", posts: 1, fresh });

async function mount(posts: ReadingPost[], fresh: string[]) {
  const ai: DigestHost["ai"] = { enabled: () => true, cached: async () => [written(fresh)], write: async () => ({ written: [], status: "ok" }) };
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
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
  const root = (view as unknown as { contentEl: El }).contentEl;
  return { root, posts };
}
const marker = (root: El): string[] => root.all().filter((e) => e.cls.has("blyg-story-updated") && e.text !== "").map((e) => e.text.trim());
const rowMark = (root: El, who: string): El => {
  const row = root.all().find((e) => e.cls.has("blyg-daily-member") && e.all().some((x) => x.text.startsWith(who))) as El;
  return row.all().find((e) => e.cls.has("blyg-mark")) as El; // the read symbol (the fake keeps classes, not aria attributes)
};

beforeEach(() => {
  clearScrolls();
  resetMarks();
  vi.stubGlobal("window", { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
});

describe("the story's '+N new posts' marker", () => {
  it("(c) two new unread give +2; reading one gives +1; reading the last removes it; marking unread again restores it; a reopen keeps it", async () => {
    const { root, posts } = await mount(members(), [B, C]);
    expect(marker(root)).toEqual(["+2 new posts"]);
    root.all().find((e) => e.cls.has("blyg-daily-headline"))?.click(); // unfold
    rowMark(root, "Bo").click();
    expect(posts.find((x) => x.remoteId === B)?.readVersion).toBe(1);
    expect(marker(root)).toEqual(["+1 new post"]);
    rowMark(root, "Cy").click();
    expect(marker(root)).toEqual([]);
    await new Promise((r) => setTimeout(r, 5)); // the queue's batch is done
    rowMark(root, "Cy").click(); // the read symbol: a tap marks it unread again
    expect(marker(root)).toEqual(["+1 new post"]);
    const again = await mount(members([B]), [B, C]); // the page opened again: B was read, C is not
    expect(marker(again.root)).toEqual(["+1 new post"]);
  });
  it("(b) a member that is new but already read is not counted", async () => {
    const { root } = await mount(members([B]), [B, C]);
    expect(marker(root)).toEqual(["+1 new post"]);
    const none = await mount(members([B, C]), [B, C]);
    expect(marker(none.root)).toEqual([]);
  });
  it("a story whose text has no new member shows no marker, whatever the page's own 'added' set holds", async () => {
    const { root } = await mount(members(), []);
    expect(marker(root)).toEqual([]);
  });
});
