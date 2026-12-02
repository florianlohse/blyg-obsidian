import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { Written } from "../../src/digest/llm";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 5 on the page: the heading of a group without a model line, and the meta line under it.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const id = (k: string): string => k.padEnd(26, "x");
const p = (k: string, text: string, h: number): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: id(k), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - h * 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Gia", authorUrl: null, sourceUrl: null,
});
type El = { text: string; cls: Set<string>; all(): El[] };
const members = ["g1", "g2", "g3"];
const posts = [p("g1", "Seedlings went into the kitchen garden today.", 5), p("g2", "The first bean shoots are up already.", 4), p("g3", "Netting went over the bean rows against pigeons.", 3)];
const written = (i: number): Written => ({ headline: `Story ${i}`, summary: `Summary ${i}.`, model: "m", posts: 2 });

async function mount(line: string, lines: Record<string, string>) {
  const ai: DigestHost["ai"] = {
    enabled: () => true,
    cached: async (c) => c.map((_, i) => written(i)),
    cachedSections: async () => [{ name: "Garden", ids: [], posts: posts.map((x) => x.remoteId), ...(Object.keys(lines).length ? { lines } : {}), groups: [{ id: id("g1"), posts: members.map(id), line }] }],
    write: async () => ({ written: [], status: "ok" }),
  };
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: posts.map((x) => ({ ...x })), mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    ai,
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  const root = (view as unknown as { contentEl: El }).contentEl;
  const card = root.all().find((e) => e.cls.has("blyg-story-group")) as El;
  return { heading: (card.all().find((e) => e.cls.has("blyg-group-headline")) as El).text, texts: card.all().map((e) => e.text) };
}
beforeEach(() => clearScrolls());

describe("a group's heading on the page", () => {
  it("without a model line: the topics of its members' saved lines, and the meta line says who wrote them", async () => {
    const { heading, texts } = await mount("", { [id("g1")]: "Gia on seedlings", [id("g2")]: "Bean shoots", [id("g3")]: "Gia on pigeon netting" });
    expect(heading).toBe("Pigeon netting, Bean shoots, Seedlings"); // the members in the order the page draws them: newest first
    expect(texts).toContain("3 posts by Gia · 3 unread");
  });
  it("without lines: keywords of the members; the meta line says who wrote them", async () => {
    const { heading, texts } = await mount("", {});
    expect(heading).not.toBe("Gia");
    expect(heading.toLowerCase()).toMatch(/bean|garden|kitchen|netting|pigeons/);
    expect(texts).toContain("3 posts by Gia · 3 unread");
  });
  it("the model's line still wins, and the meta line is as before", async () => {
    const { heading, texts } = await mount("Gia on her kitchen garden", { [id("g1")]: "Seedlings" });
    expect(heading).toBe("Gia on her kitchen garden");
    expect(texts).toContain("3 posts by Gia · 3 unread");
  });
});
