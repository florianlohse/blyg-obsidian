import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { ReadingPost } from "../../src/studio/reading";

// Thumbnails in the Daily (hub image plan, 2026-12-05; mockup B): a framed thumbnail at the right of a row, a story's thumbnail with a "+N" badge, a credit line for a post of pictures only, and the setting
// "Pictures in the Daily" (load as drawn, or a placeholder that loads on tap; the owner's own Studio loads either way). Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
let n = 0;
const post = (html: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `ph${String(++n).padStart(24, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000 + n * 1000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: html, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const WORDS = "<p>The quay is open again and the ferry runs on the old timetable from Monday.</p>";
const A = '<img src="https://img.example.com/a.png" alt="A boat">';
type El = { text: string; tag: string; cls: Set<string>; attrs: Record<string, string>; children: El[]; click(): void; all(): El[] };

async function mount(posts: ReadingPost[], photos?: DigestHost["photos"]): Promise<{ root: El; view: unknown }> {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    ...(photos ? { photos } : {}),
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return { root: (view as unknown as { contentEl: El }).contentEl, view };
}
const storyReply = (lead: ReadingPost): ReadingPost => post("<p>Lovely, I took some pictures there yesterday as well, here they are.</p>", { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId } });
const imgs = (root: El): El[] => root.all().filter((e) => e.tag === "img");
const boxes = (root: El): El[] => root.all().filter((e) => e.cls.has("blyg-photo"));
const always = { mode: () => "always" as const, origin: () => null };
beforeEach(() => clearScrolls());

describe("thumbnails in the Daily", () => {
  it("draws no thumbnail and requests nothing when the host gives no photo source (as before)", async () => {
    const { root } = await mount([post(WORDS + A)]);
    expect(boxes(root)).toHaveLength(0);
    expect(imgs(root)).toHaveLength(0);
  });
  it("a single post with a picture gets no thumbnail and requests nothing, only a small image mark in its byline", async () => {
    const { root } = await mount([post(WORDS + A)], always);
    expect(boxes(root)).toHaveLength(0);
    expect(imgs(root)).toHaveLength(0);
    const row = root.all().find((e) => e.cls.has("blyg-story-mixed")) as El;
    const mark = row.all().find((e) => e.cls.has("blyg-image-mark")) as El;
    expect(mark.attrs["aria-label"]).toBe("1 image");
    expect(mark.all().some((e) => e.cls.has("blyg-image-mark-count"))).toBe(false);
  });
  it("the image mark shows without a photo source too, and counts several pictures", async () => {
    const { root } = await mount([post(WORDS + A + A.replace("a.png", "b.png"))]);
    const mark = root.all().find((e) => e.cls.has("blyg-image-mark")) as El;
    expect(mark.attrs["aria-label"]).toBe("2 images");
    expect(mark.all().find((e) => e.cls.has("blyg-image-mark-count"))?.text).toBe("2");
  });
  it("a post without a picture, or with only a data: or javascript: address, gets none", async () => {
    const { root } = await mount([post(WORDS), post(WORDS + '<img src="data:image/png;base64,AAAA"><img src="javascript:alert(1)">')], always);
    expect(boxes(root)).toHaveLength(0);
  });
  it("'click': a story's picture from another server waits behind a button and loads that one picture when tapped; nothing is requested before", async () => {
    const lead = post(WORDS + A);
    const { root } = await mount([lead, storyReply(lead)], { mode: () => "click", origin: () => null });
    expect(imgs(root)).toHaveLength(0);
    const box = boxes(root)[0] as El;
    expect(box.cls.has("is-waiting")).toBe(true);
    const btn = box.children.find((c) => c.tag === "button") as El;
    expect(btn.attrs["aria-label"]).toBe("Load photo (img.example.com)");
    btn.click();
    expect(imgs(root).map((i) => i.attrs.src)).toEqual(["https://img.example.com/a.png"]);
  });
  it("'click': a story's picture from the owner's own Studio loads without a tap, as in the reader", async () => {
    const lead = post(WORDS + '<img src="https://studio.example.net/m/1.png">');
    const { root } = await mount([lead, storyReply(lead)], { mode: () => "click", origin: () => "https://studio.example.net" });
    expect(imgs(root)).toHaveLength(1);
  });
  it("a post of pictures only keeps 'Image post' with its normal byline and the image mark, no credit line and no thumbnail", async () => {
    const { root } = await mount([post(A, { authorName: "Bo" }), post(WORDS)], always);
    const row = root.all().filter((e) => e.cls.has("blyg-story-mixed")).find((e) => e.all().some((x) => x.text === "Image post")) as El;
    expect(row.all().some((x) => x.cls.has("blyg-photo-credit"))).toBe(false);
    expect(row.all().some((x) => x.cls.has("blyg-image-mark"))).toBe(true);
    expect(row.all().some((x) => x.tag === "img")).toBe(false);
  });
  it("a story's thumbnail comes after its headline (never on the headline's line), before the summary, and counts every picture of its posts in a '+N' badge", async () => {
    const lead = post(WORDS + A);
    const reply = post("<p>Lovely, I took two pictures yesterday as well, here they are.</p>" + A.replace("a.png", "b.png") + A.replace("a.png", "c.png"), { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId } });
    const { root } = await mount([lead, reply], always);
    const card = root.all().find((e) => e.cls.has("blyg-story") && !e.cls.has("blyg-story-group")) as El;
    expect(card.cls.has("blyg-has-photo")).toBe(true);
    expect(card.children[0]?.cls.has("blyg-story-headline")).toBe(true);
    expect(card.children[1]?.cls.has("blyg-story-lede")).toBe(true);
    expect(card.children[1]?.children.some((e) => e.cls.has("blyg-photo-lead"))).toBe(true);
    expect(card.all().find((e) => e.cls.has("blyg-photo-count"))?.text).toBe("+2");
    expect(imgs(card)).toHaveLength(1); // one thumbnail, not one per picture
  });
  it("the thumbnail sits in the summary's row, never beside the headline (the headline is not a flex sibling of it)", async () => {
    const lead = post(WORDS + A);
    const { root } = await mount([lead, storyReply(lead)], always);
    const card = root.all().find((e) => e.cls.has("blyg-story") && !e.cls.has("blyg-story-group")) as El;
    const head = card.children.find((e) => e.cls.has("blyg-story-headline")) as El;
    const lede = card.children.find((e) => e.cls.has("blyg-story-lede")) as El;
    expect(card.children.some((e) => e.cls.has("blyg-photo"))).toBe(false); // no photo is a direct child of the card: nothing shares the headline's line
    expect(lede.children.some((e) => e.cls.has("blyg-photo-lead"))).toBe(true);
    expect(card.children.indexOf(head)).toBeLessThan(card.children.indexOf(lede));
    expect(head.all().some((e) => e.cls.has("blyg-photo"))).toBe(false);
    // the stylesheet: the lede is a flex row with the tops level, the headline takes the full width
    const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/\.blyg-story-lede \{[^}]*display: flex; align-items: flex-start/);
    expect(css).toMatch(/\.blyg-has-photo > button\.blyg-story-headline \{ display: block; width: 100%; \}/);
    expect(css).not.toMatch(/\.blyg-has-photo > \.blyg-photo-lead/); // the old float rule is gone
  });
  it("a story without a picture has no lede row", async () => {
    const lead = post(WORDS);
    const { root } = await mount([lead, storyReply(lead)], always);
    expect(root.all().some((e) => e.cls.has("blyg-story-lede"))).toBe(false);
  });
  it("the page's facts count what was drawn to load and what waits (report line I9)", async () => {
    const l1 = post(WORDS + A);
    const l2 = post("<p>Dahlias overwinter best in a cold dry shed, wrapped in newspaper.</p>" + A.replace("img.example.com", "two.example.com"));
    const posts = [l1, storyReply(l1), l2, storyReply(l2), post("<p>Why I stopped keeping a reading log, after six years of it.</p>")];
    const { view } = await mount(posts, { mode: () => "click", origin: () => null });
    expect((view as { pageFacts(): { photos?: unknown } }).pageFacts().photos).toEqual({ mode: "click", loading: 0, waiting: 2 });
    const second = await mount(posts, always);
    expect((second.view as { pageFacts(): { photos?: unknown } }).pageFacts().photos).toEqual({ mode: "always", loading: 2, waiting: 0 });
  });
});
