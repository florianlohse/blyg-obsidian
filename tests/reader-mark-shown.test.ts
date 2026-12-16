// #260: marking the posts a Feed filter shows as read, one after the other, stopping at the first refusal.
import { describe, expect, it } from "vitest";
import type { ReadingPost } from "../src/studio/reading";
import { markShown, markShownLabel, markShownNote, shownMarker, toMark } from "../src/ui/readerMarkShown";
import { drawFilterTail } from "../src/ui/readerFilterTail";

const mk = (id: string, patch: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s", subscriptionTitle: "S", origin: null, remoteId: id, kind: "fragment", withdrawn: false, version: 2, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...patch });

describe("toMark", () => {
  it("keeps unread posts, not read, withdrawn or own ones", () => {
    const list = [mk("a"), mk("b", { readVersion: 2 }), mk("c", { withdrawn: true }), mk("d", { own: true }), mk("e", { readVersion: 1 })];
    expect(toMark(list).map((p) => p.remoteId)).toEqual(["a", "e"]);
  });
});

describe("markShown", () => {
  const rig = (refuse: string | null = null) => {
    const sent: string[] = [];
    const sleeps: number[] = [];
    const read = new Set<string>();
    return {
      sent, sleeps,
      deps: {
        setRead: async (p: ReadingPost) => { sent.push(p.remoteId); if (p.remoteId !== refuse) read.add(p.remoteId); },
        isRead: (p: ReadingPost) => read.has(p.remoteId),
        sleep: async (ms: number) => void sleeps.push(ms),
      },
    };
  };
  it("marks the fixed list in order with a pause between two marks", async () => {
    const r = rig();
    const out = await markShown([mk("a"), mk("b", { readVersion: 2 }), mk("c"), mk("d")], r.deps);
    expect(r.sent).toEqual(["a", "c", "d"]);
    expect(r.sleeps).toHaveLength(2);
    expect(out).toEqual({ marked: 3, left: 0 });
  });
  it("stops at the first refusal and counts what is left", async () => {
    const r = rig("c");
    const out = await markShown([mk("a"), mk("b"), mk("c"), mk("d"), mk("e")], r.deps);
    expect(r.sent).toEqual(["a", "b", "c"]);
    expect(out).toEqual({ marked: 2, left: 3 });
    expect(markShownNote(out)).toContain("3 were not marked");
  });
  it("does nothing for a list with no unread post", async () => {
    const r = rig();
    expect(await markShown([mk("a", { readVersion: 2 })], r.deps)).toEqual({ marked: 0, left: 0 });
    expect(r.sent).toEqual([]);
  });
});

describe("texts", () => {
  it("says what the button does", () => {
    expect(markShownLabel(12, false)).toBe("Mark 12 as read");
    expect(markShownLabel(12, true)).toBe("Mark 12 shown as read");
    expect(markShownNote({ marked: 1, left: 0 })).toBe("Marked 1 post as read.");
    expect(markShownNote({ marked: 4, left: 0 })).toBe("Marked 4 posts as read.");
  });
});

describe("shownMarker", () => {
  it("counts the unread posts, runs once at a time, says the result and repaints", async () => {
    const said: string[] = [];
    let painted = 0;
    const read = new Set<string>();
    const busy = { on: false };
    const list = [mk("a"), mk("b")];
    const d = { setRead: async (p: ReadingPost) => void read.add(p.remoteId), isRead: (p: ReadingPost) => read.has(p.remoteId), sleep: async () => {}, say: (t: string) => void said.push(t), repaint: () => void painted++, busy };
    const m = shownMarker(list, d);
    expect(m.count).toBe(2);
    m.run();
    m.run(); // a second press while one run is going does nothing
    expect(shownMarker(list, d).count).toBe(0);
    await new Promise((r) => setTimeout(r, 5));
    expect(said).toEqual(["Marked 2 posts as read."]);
    expect(painted).toBe(1);
    expect(busy.on).toBe(false);
  });
});

describe("the filter row's button", () => {
  const rig = (markShown?: { count: number; run: () => void }, filtered = false) => {
    const buttons: string[] = [];
    const chips = { createSpan: () => ({}) as HTMLElement } as unknown as HTMLElement;
    drawFilterTail(chips, { shown: 3, total: 9, filtered, button: (t) => { buttons.push(t); return {} as HTMLElement; }, clear: () => {}, ...(markShown ? { markShown } : {}) });
    return buttons;
  };
  it("shows the count of posts a mark would change, only when there are some", () => {
    expect(rig({ count: 5, run: () => {} })).toEqual(["Mark 5 as read"]);
    expect(rig({ count: 5, run: () => {} }, true)).toEqual(["Mark 5 shown as read", "Clear filter"]);
    expect(rig({ count: 0, run: () => {} })).toEqual([]);
    expect(rig()).toEqual([]);
  });
});
