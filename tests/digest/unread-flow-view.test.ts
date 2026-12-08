import { describe, expect, it } from "vitest";
import { vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView } from "../../src/ui/DigestView";
import type { ReadingPost } from "../../src/studio/reading";

// The Daily hands "Unread only" on when "Read N unread posts" opens the first unread post; a plain open leaves the stored toggle alone.
type El = { cls: Set<string>; click(): void; all(): El[] };
const NOW = Date.parse("2030-03-10T12:00:00Z");
const mk = (i: number, text: string, read: boolean, over: Partial<ReadingPost> = {}): ReadingPost =>
  ({ subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `uf${String(i).padStart(24, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: read ? 1 : null, observedAt: new Date(NOW - 3600_000 + i * 1000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over });

describe("the Daily's unread button", () => {
  it("openPost gets { unreadOnly: true } from the button, and a plain open does not", async () => {
    const lead = mk(1, "The quay is open again and the ferry runs on the old timetable from Monday.", true);
    const reply = mk(2, "Lovely, I took some pictures there yesterday as well, here they are.", false, { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId } });
    const single = mk(3, "Why I stopped keeping a reading log, after six years of it.", false);
    const calls: Array<{ id: string; opts: unknown }> = [];
    const host = { loadList: () => Promise.resolve({ posts: [lead, reply, single], mentions: [], savedAt: NOW }), edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }), font: () => "serif", showFeed: () => Promise.resolve(), openPost: (p: ReadingPost, _l: unknown, _o: unknown, opts?: unknown) => (calls.push({ id: p.remoteId, opts }), Promise.resolve()), openWeb: () => undefined };
    const view = new BlygDailyView({ id: "leaf" } as never, host as never);
    await view.onOpen();
    const el = (view as unknown as { contentEl: El }).contentEl;
    const btn = el.all().find((e) => e.cls.has("blyg-toc-continue"));
    expect(btn).toBeDefined();
    btn?.click();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.opts).toEqual({ unreadOnly: true });
    el.all().find((e) => e.cls.has("blyg-story-line"))?.click();
    expect(calls.at(-1)?.opts).toBeUndefined();
  });
});
