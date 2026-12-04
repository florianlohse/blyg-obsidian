import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { ReadingPost } from "../../src/studio/reading";

// Hub #352 items 1 and 2 on the page: a post of pictures only reads "Image post" with its author where its words would show (a single row, a story's member row); two such posts do not
// make a story. Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
let n = 0;
const post = (html: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `iv${String(++n).padStart(24, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000 + n * 1000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: html, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const IMG = '<p><img src="https://img.example.com/a.png" alt="A descriptive alt text"></p>';
type El = { text: string; tag: string; cls: Set<string>; children: El[]; click(): void; all(): El[] };

async function mount(posts: ReadingPost[]): Promise<El> {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return (view as unknown as { contentEl: El }).contentEl;
}
const texts = (root: El): string[] => root.all().map((e) => e.text).filter((t) => t !== "");
beforeEach(() => clearScrolls());

describe("image-only posts in the Daily", () => {
  it("a single image post: 'Image post' in bold with 'by <author>' under it, never the alt text", async () => {
    const root = await mount([post(IMG, { authorName: "Bo" }), post("<p>A lone post about the weather this week, nothing more.</p>")]);
    const row = root.all().filter((e) => e.cls.has("blyg-story-mixed")).find((e) => texts(e).includes("Image post"));
    expect(row).toBeDefined();
    expect(texts(row as El)).toEqual(expect.arrayContaining(["Image post", "by Bo"]));
    expect(texts(root).some((t) => /alt text/.test(t))).toBe(false);
  });
  it("two image posts of one author do not make a story: no story card, two rows", async () => {
    const a = post(IMG);
    const b = post(IMG, { isReply: true, stubTarget: { origin: a.origin ?? "", id: a.remoteId } });
    const root = await mount([a, b]);
    expect(root.all().some((e) => e.cls.has("blyg-story-headline") && !e.cls.has("blyg-group-headline"))).toBe(false);
    expect(texts(root).filter((t) => t === "Image post")).toHaveLength(2);
  });
  it("an image reply in a story of words: its member row says 'Image post'", async () => {
    const lead = post("<p>Harbour lantern tide festival planned on the quay tonight, bring a coat.</p>");
    const reply = post(IMG, { authorName: "Cy", isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId } });
    const root = await mount([lead, reply]);
    root.all().find((e) => e.cls.has("blyg-daily-headline"))?.click(); // unfold the story
    const member = root.all().find((e) => e.cls.has("blyg-daily-member") && texts(e).some((t) => t.startsWith("Cy")));
    expect(texts(member as El)).toEqual(expect.arrayContaining(["Cy (reply)", "Image post"]));
  });
});
