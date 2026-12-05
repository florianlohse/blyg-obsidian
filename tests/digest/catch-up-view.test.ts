import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import { WINDOW_BY_CREATED } from "../../src/digest/windowRule";
import type { ReadingPost } from "../../src/studio/reading";

// The Daily's header has no "Catch up" line in any edition (the line was removed; the report's catch_up facts stay, see report.test.ts). Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const D = 24 * 3600_000;
let n = 0;
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s-fern", subscriptionTitle: "Fern Notes", origin: "https://fern.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000).toISOString(), created: new Date(NOW - 5 * D).toISOString(), isReply: false, stubTarget: null, contentHtml: `<p>Words number ${n} about a subject of its own, long enough to count.</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; tag: string; cls: Set<string>; children: El[]; all(): El[] };

async function mount(posts: ReadingPost[], rule: number | null = WINDOW_BY_CREATED) {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW, ...(rule !== null ? { win: rule } : {}) }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return (view as unknown as { contentEl: El }).contentEl;
}
const texts = (root: El): string[] => root.all().map((e) => e.text);

beforeEach(() => clearScrolls());

describe("the Daily header has no Catch up line", () => {
  const older = (): ReadingPost[] => [post(), post(), post(), post({ subscriptionId: "s-moss", subscriptionTitle: "Moss Log" })]; // written before the window, arrived in it, unread: the old line's trigger
  it("draws none for one blyg, several blygs, a read post, or an older-rule edition", async () => {
    for (const root of [await mount(older()), await mount([post()]), await mount([post({ readVersion: 1 })]), await mount(older(), null)]) {
      expect(root.all().some((e) => e.cls.has("blyg-daily-catchup"))).toBe(false);
      expect(texts(root).some((t) => /Catch up/i.test(t) || /Open in Feed/.test(t))).toBe(false);
    }
  });
  it("keeps the edition metadata under the masthead", async () => {
    const root = await mount(older());
    const kids = root.children.map((c) => [...c.cls].join(" "));
    expect(kids.some((c) => c.includes("blyg-daily-markstatus"))).toBe(true);
    expect(texts(root).some((t) => /posts? in this edition, as of/.test(t))).toBe(true);
  });
});
