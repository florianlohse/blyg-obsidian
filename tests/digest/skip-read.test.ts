import { describe, expect, it } from "vitest";
import { migrateSettings } from "../../src/settings/migrate";
import { DigestWalk, stepLabel, stepTarget, skipToggle } from "../../src/ui/readerSteps";
import type { ReadingPost } from "../../src/studio/reading";

const post = (id: string, read: boolean): ReadingPost =>
  ({ subscriptionId: "s", subscriptionTitle: "S", origin: "https://a.example/", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: read ? 1 : null }) as unknown as ReadingPost;

const list = [post("a", true), post("b", false), post("c", true), post("d", false), post("e", true)];
const walk = (skip: boolean): DigestWalk => {
  const w = new DigestWalk();
  w.set(list);
  w.skipRead = skip;
  return w;
};

describe("#193 skip read", () => {
  it("off: Previous and Next are the plain neighbours and the counter counts all posts", () => {
    const at = walk(false).where(list[2]!)!;
    expect([stepTarget(at, -1), stepTarget(at, 1)]).toEqual([1, 3]);
    expect(stepLabel(at).numbers).toBe("3 of 5");
  });
  it("on: both directions pass over read posts; the open read post keeps its place", () => {
    const w = walk(true);
    const mid = w.where(list[2]!)!; // c, read
    expect([stepTarget(mid, -1), stepTarget(mid, 1)]).toEqual([1, 3]);
    expect(stepLabel(mid).numbers).toBe("2 unread");
    const first = w.where(list[1]!)!; // b, unread: nothing unread before it
    expect([stepTarget(first, -1), stepTarget(first, 1)]).toEqual([null, 3]);
    expect(stepLabel(first).numbers).toBe("1 of 2 unread");
    const last = w.where(list[3]!)!;
    expect([stepTarget(last, -1), stepTarget(last, 1)]).toEqual([1, null]);
    expect(stepLabel(last).numbers).toBe("2 of 2 unread");
  });
  it("on, all read: no way on, the counter says none unread", () => {
    const all = [post("x", true), post("y", true)];
    const w = new DigestWalk();
    w.set(all);
    w.skipRead = true;
    const at = w.where(all[0]!)!;
    expect([stepTarget(at, -1), stepTarget(at, 1)]).toEqual([null, null]);
    expect(stepLabel(at).numbers).toBe("0 unread");
  });
  it("marking the open post read while on changes the count, not the place", () => {
    const w = walk(true);
    const live = (q: ReadingPost): ReadingPost => (q.remoteId === "b" ? { ...q, readVersion: 1 } : q);
    const at = w.where(list[1]!, live)!;
    expect(at.at).toBe(1);
    expect(stepLabel(at).numbers).toBe("1 unread");
    expect(stepTarget(at, 1)).toBe(3);
  });
  it("the switch is only offered in the Daily's walk and reports its state", () => {
    const made: Array<{ text: string; cls?: string; icon?: string; label?: string; pressed?: boolean }> = [];
    const h = { button: (_p: unknown, text: string, _run: unknown, o: { cls?: string; icon?: string; label?: string; pressed?: boolean }) => (made.push({ text, cls: o.cls, icon: o.icon, label: o.label, pressed: o.pressed }), { setAttr: () => undefined }) } as never;
    skipToggle({} as never, { keys: ["a"], at: 0, mode: "feed" }, false, h, () => undefined);
    expect(made).toEqual([]);
    skipToggle({} as never, { keys: ["a"], at: 0, mode: "digest" }, true, h, () => undefined);
    expect(made).toEqual([{ text: "", cls: "blyg-reader-skipread is-on", icon: "list-filter", label: "Unread only", pressed: true }]); // a glyph button: it must fit a 320 px thumb row (#443)
  });
  it("is kept in a store (the settings) so a restart finds it; without one it stays in the object", () => {
    let saved = false;
    const store = { get: () => saved, set: (on: boolean) => void (saved = on) };
    const a = new DigestWalk();
    a.store = store;
    a.skipRead = true;
    expect(saved).toBe(true);
    const b = new DigestWalk(); // a new session of the reader
    b.store = store;
    expect(b.skipRead).toBe(true);
    const plain = new DigestWalk();
    plain.skipRead = true;
    expect(plain.skipRead).toBe(true);
  });
  it("the saved setting survives loading data.json, and absent means off", () => {
    const rp = (migrateSettings({ readerPane: { skipRead: true } }).settings as { readerPane: { skipRead?: boolean } }).readerPane;
    expect(rp.skipRead).toBe(true);
    const off = (migrateSettings({ readerPane: {} }).settings as { readerPane: { skipRead?: boolean } }).readerPane;
    expect(off.skipRead).toBeUndefined();
  });
});

describe("the Unread count of the All | Unread switch", () => {
  it("is the same number whichever segment is chosen (it used to show 0 under All)", () => {
    const off = walk(false).where(list[2]!)!;
    const on = walk(true).where(list[2]!)!;
    expect(off.unreadTotal).toBe(2);
    expect(on.unreadTotal).toBe(2);
    expect(on.unread?.total).toBe(2);
    expect(stepLabel(off).numbers).toBe("3 of 5"); // the counter text under All is unchanged
  });
});

describe("the post view's switch is one view for the feed and the Daily", () => {
  it("the same walk gives the same position and the same Unread count whichever list it is", async () => {
    const { buildStep, unreadOf } = await import("../../src/ui/readerSteps");
    const keys = list.map((p) => `${p.subscriptionId}/${p.remoteId}`);
    const open = unreadOf(keys, list, (q) => q);
    expect(open).toEqual([false, true, false, true, false]);
    const feed = buildStep(keys, 2, "feed", open, true);
    const digest = buildStep(keys, 2, "digest", open, true);
    expect({ ...feed, mode: "x" }).toEqual({ ...digest, mode: "x" });
    expect(buildStep(keys, 2, "feed", open, false).unreadTotal).toBe(2);
  });
});
