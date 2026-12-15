import { describe, expect, it } from "vitest";
import { vi } from "vitest";

vi.stubGlobal("window", { setTimeout, clearTimeout });
vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView } from "../../src/ui/DigestView";
import type { ReadingPost } from "../../src/studio/reading";

// #477: the Saved section; the Daily hands "Unread only" on when "Read N unread posts" opens the first unread post; a plain open leaves the stored toggle alone.
type El = { cls: Set<string>; click(): void; all(): El[] };
const NOW = Date.parse("2030-03-10T12:00:00Z");
const mk = (i: number, text: string, read: boolean, over: Partial<ReadingPost> = {}): ReadingPost =>
  ({ subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `uf${String(i).padStart(24, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: read ? 1 : null, observedAt: new Date(NOW - 3600_000 + i * 1000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over });


describe("the Daily's Saved section (#477)", () => {
  it("lists the saved posts last, with a Contents entry, and leaves the edition's unread count and walk order alone", async () => {
    const a = mk(1, "The quay is open again and the ferry runs on the old timetable from Monday.", false);
    const b = mk(2, "Why I stopped keeping a reading log, after six years of it.", false);
    const old = mk(9, "An older post that is saved but lies outside this edition entirely.", false, { observedAt: new Date(NOW - 30 * 86400_000).toISOString() });
    const opened: string[] = [];
    const shelf = { on: () => true, ready: () => true, has: () => false, count: () => 1, full: () => false, opening: () => Promise.resolve(), reset: () => undefined, toggle: () => Promise.resolve({ ok: true, saved: true }), saved: () => Promise.resolve([old]) };
    const host = { shelf, loadList: () => Promise.resolve({ posts: [a, b], mentions: [], savedAt: NOW }), edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }), font: () => "serif", showFeed: () => Promise.resolve(), openPost: (p: ReadingPost) => (opened.push(p.remoteId), Promise.resolve()), openWeb: () => undefined };
    const view = new BlygDailyView({ id: "leaf" } as never, host as never);
    await view.onOpen();
    await new Promise((r) => setTimeout(r, 0));
    const el = (view as unknown as { contentEl: El & { text?: string } }).contentEl;
    const all = el.all() as Array<El & { text?: string }>;
    expect(all.some((e) => e.cls.has("blyg-daily-saved") && e.all().length > 1)).toBe(true);
    expect(all.some((e) => e.text === "Saved")).toBe(true);
    // the unread button still counts only the edition's two posts
    expect(all.find((e) => e.cls.has("blyg-toc-continue"))?.text).toBe("Read 2 unread posts");
    expect((view as unknown as { order: ReadingPost[] }).order.map((p) => p.remoteId)).not.toContain(old.remoteId);
  });
});
