import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import { clearHiddenSources, setHiddenSources } from "../../src/digest/sourceFilter";
import type { ReadingPost } from "../../src/studio/reading";

// #195: a hidden source's posts are off the page, the banner says so, and "Show all" brings them back.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const ED = NOW - 6 * 3600_000;
const p = (k: string, sub: string, h: number): ReadingPost => ({
  subscriptionId: sub, subscriptionTitle: `Blyg ${sub}`, origin: `https://${sub}.example.com/`, remoteId: k.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - h * 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>Post ${k} of ${sub}.</p>`, contentMd: "", authorName: null, authorUrl: null, sourceUrl: null,
});
type El = { text: string; cls: Set<string>; all(): El[]; click?(): void; dispatch?(t: string): void };
const posts = [p("a1", "one", 5), p("a2", "one", 4), p("b1", "two", 3)];

async function mount() {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: posts.map((x) => ({ ...x })), mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ id: ED, since: ED, until: NOW }),
    font: () => "serif", showFeed: () => Promise.resolve(), openPost: () => Promise.resolve(), openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  return (view as unknown as { contentEl: El }).contentEl.all();
}
beforeEach(() => (clearScrolls(), clearHiddenSources()));

describe("the source filter on the page", () => {
  it("shows every post and no banner when nothing is hidden", async () => {
    const all = await mount();
    expect(all.some((e) => e.cls.has("blyg-daily-hidden"))).toBe(false);
    expect(all.some((e) => e.text.includes("Post a1") || e.text.includes("Post b1"))).toBe(true);
  });
  it("hides a source's posts for the edition and says so under the masthead", async () => {
    setHiddenSources(ED, ["two"]);
    const all = await mount();
    const banner = all.find((e) => e.cls.has("blyg-daily-hidden")) as El;
    expect(banner.all().map((e) => e.text).join(" ")).toContain("1 source hidden");
    expect(banner.all().some((e) => e.text === "Show all")).toBe(true);
    expect(all.some((e) => e.text.includes("Post b1"))).toBe(false);
  });
});
