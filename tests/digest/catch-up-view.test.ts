import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import { WINDOW_BY_CREATED } from "../../src/digest/windowRule";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 4: the catch-up line under the masthead's meta line, and its "Open in Feed". Fixtures are invented.
const NOW = Date.parse("2030-03-10T12:00:00Z");
const D = 24 * 3600_000;
let n = 0;
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s-fern", subscriptionTitle: "Fern Notes", origin: "https://fern.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000).toISOString(), created: new Date(NOW - 5 * D).toISOString(), isReply: false, stubTarget: null, contentHtml: `<p>Words number ${n} about a subject of its own, long enough to count.</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; tag: string; cls: Set<string>; children: El[]; click(): void; all(): El[] };

async function mount(posts: ReadingPost[], rule: number | undefined = WINDOW_BY_CREATED) {
  const opened: Array<{ id: string; name: string }> = [];
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW, ...(rule !== undefined ? { win: rule } : {}) }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openFeed: (_leaf, blyg) => Promise.resolve(void opened.push(blyg)),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
  };
  const view = new BlygDailyView({ id: "leaf" } as never, host);
  await view.onOpen();
  const root = (view as unknown as { contentEl: El }).contentEl;
  return { root, opened };
}
const line = (root: El): El | undefined => root.all().find((e) => e.cls.has("blyg-daily-catchup"));
const lineText = (root: El): string | null => line(root)?.children.map((c) => c.text).join("") ?? null;

beforeEach(() => clearScrolls());

describe("the catch-up line", () => {
  it("one blyg: 'Catch up: N earlier posts from <blyg>, new to you · Open in Feed' (singular for one post)", async () => {
    const { root } = await mount([...Array.from({ length: 3 }, () => post()), post({ subscriptionId: "x", created: new Date(NOW - 3600_000).toISOString() })]);
    expect(lineText(root)).toBe("Catch up: 3 earlier posts from Fern Notes, new to you · Open in Feed");
    const one = await mount([post()]);
    expect(lineText(one.root)).toBe("Catch up: 1 earlier post from Fern Notes, new to you · Open in Feed");
  });
  it("several blygs: the largest two by name with their counts, each name opens the Feed for that blyg, then 'and K more blygs'", async () => {
    const rows = [post(), post(), post(), post({ subscriptionId: "s-moss", subscriptionTitle: "Moss Log" }), post({ subscriptionId: "s-moss", subscriptionTitle: "Moss Log" }), post({ subscriptionId: "s-reed", subscriptionTitle: "Reed Post" }), post({ subscriptionId: "s-oak", subscriptionTitle: "Oak Page" })];
    const { root, opened } = await mount(rows);
    expect(lineText(root)).toBe("Catch up: Fern Notes 3, Moss Log 2 · and 2 more blygs");
    line(root)?.all().find((e) => e.tag === "button" && e.text === "Moss Log 2")?.click();
    expect(opened).toEqual([{ id: "s-moss", name: "Moss Log" }]);
    const two = await mount([post(), post({ subscriptionId: "s-moss", subscriptionTitle: "Moss Log" })]);
    expect(lineText(two.root)).toBe("Catch up: Fern Notes 1, Moss Log 1");
  });
  it("is hidden when there is nothing to catch up on, for a read post, and for an edition made under the older window rule", async () => {
    expect(line((await mount([post({ created: new Date(NOW - 3600_000).toISOString() })])).root)).toBeUndefined(); // created in the window
    expect(line((await mount([post({ readVersion: 1 })])).root)).toBeUndefined();
    expect(line((await mount([post()], undefined)).root)).toBeUndefined(); // an edition without `win`: not drawn
  });
  it("'Open in Feed' asks the host to open the Feed for that blyg", async () => {
    const { root, opened } = await mount([post(), post()]);
    line(root)?.all().find((e) => e.tag === "button" && e.text === "Open in Feed")?.click();
    expect(opened).toEqual([{ id: "s-fern", name: "Fern Notes" }]);
  });
  it("sits under the meta line", async () => {
    const { root } = await mount([post()]);
    const kids = root.children.map((c) => [...c.cls].join(" "));
    const meta = kids.findIndex((c) => c.includes("blyg-daily-markstatus"));
    expect(kids.findIndex((c) => c.includes("blyg-daily-catchup"))).toBe(meta + 1);
  });
});
