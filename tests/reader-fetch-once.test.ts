// The "Your Studio has not fetched this post yet" warning (plan E-reader, #329 with #323): a post the Studio does not hold (a 404 on its imported copy) is fetched on its own once per blyg,
// without polling, and the warning is drawn only when that failed. Reply and the read mark stay off for a post the Studio does not hold, whatever a peek said.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askStudioToFetch, fetchOnce, forgetFetches, isFetching, type FetchHost } from "../src/ui/readerFetch";
import { isFetched, settleCheck } from "../src/ui/readerHeld";
import type { ReadingPost } from "../src/studio/reading";

const post = (id: string, sub = "sub-1"): ReadingPost => ({ subscriptionId: sub, subscriptionTitle: "Example blyg", origin: "https://your-blyg.example.com/", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null });

beforeEach(() => {
  forgetFetches();
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What the reader does for a post that is not in the feed: the check, then the automatic fetch. `held` answers each look. */
function reader(host: FetchHost) {
  const notFetched = new Set<string>();
  const said: string[] = [];
  const drawn: boolean[] = []; // whether the warning would be drawn at each redraw
  const open = async (p: ReadingPost): Promise<void> => {
    const key = p.remoteId;
    const held = await host.isImported(p);
    const changed = settleCheck(held, key, notFetched);
    const show = (): void => void drawn.push(!isFetched(notFetched.has(key), false) && !isFetching(key));
    const screen = { say: (t: string) => void said.push(t), alive: () => true, fetched: () => (notFetched.delete(key), show()) };
    if (held === false) void fetchOnce(p.subscriptionId, key, () => askStudioToFetch(host, p, screen), show);
    if (changed) show();
  };
  return { open, notFetched, said, drawn };
}
const settle = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(20_000));

describe("a post the Studio does not hold", () => {
  it("is fetched on its own once; when it arrives the warning is never drawn", async () => {
    let imported = false;
    const resync = vi.fn(async () => ((imported = true), { ok: true as const }));
    const r = reader({ resyncBlyg: resync, isImported: async () => imported });
    await r.open(post("a"));
    await settle();
    expect(resync).toHaveBeenCalledTimes(1);
    expect(r.said).toContain("Your Studio has fetched this post.");
    expect(r.drawn.every((shown) => shown === false)).toBe(true); // hidden while fetching, gone once fetched
    expect(r.notFetched.has("a")).toBe(false);
  });
  it("when the fetch does not bring it, the warning is drawn after the attempt (and not before)", async () => {
    const resync = vi.fn(async () => ({ ok: true as const }));
    const r = reader({ resyncBlyg: resync, isImported: async () => false });
    await r.open(post("a"));
    expect(r.drawn.at(-1)).toBe(false); // while it asks
    await settle();
    expect(r.said.at(-1)).toBe("The Studio has not fetched this post yet. Try again in a minute.");
    expect(r.drawn.at(-1)).toBe(true);
    expect(r.notFetched.has("a")).toBe(true); // Reply and the read mark stay off
  });
  it("a refused request (no permission, unreachable) ends the attempt at once and shows the warning with the reason in the status", async () => {
    const r = reader({ resyncBlyg: async () => ({ ok: false, message: "Your token cannot ask the Studio to fetch a blyg." }), isImported: async () => false });
    await r.open(post("a"));
    await settle();
    expect(r.said.at(-1)).toBe("Your token cannot ask the Studio to fetch a blyg.");
    expect(r.drawn.at(-1)).toBe(true);
  });
  it("asks once per blyg: a second post of the same blyg is flagged with no second request; another blyg asks for itself", async () => {
    const resync = vi.fn(async () => ({ ok: true as const }));
    const r = reader({ resyncBlyg: resync, isImported: async () => false });
    await r.open(post("a"));
    await settle();
    await r.open(post("b"));
    await settle();
    expect(resync).toHaveBeenCalledTimes(1);
    expect(r.drawn.at(-1)).toBe(true); // the second shows its warning at once
    await r.open(post("c", "sub-2"));
    await settle();
    expect(resync).toHaveBeenCalledTimes(2);
  });
  it("makes no request of its own for a post the Studio holds, or when it cannot be told", async () => {
    const resync = vi.fn(async () => ({ ok: true as const }));
    for (const held of [true, null]) {
      forgetFetches();
      const r = reader({ resyncBlyg: resync, isImported: async () => held });
      await r.open(post("a"));
      await settle();
      expect(r.drawn.every((shown) => shown === false)).toBe(true);
    }
    expect(resync).not.toHaveBeenCalled();
  });
  it("looks a bounded number of times, with no timer left behind", async () => {
    const looks = vi.fn(async () => false);
    const r = reader({ resyncBlyg: async () => ({ ok: true }), isImported: looks });
    await r.open(post("a"));
    await settle();
    const after = looks.mock.calls.length;
    expect(after).toBeLessThanOrEqual(1 + 4); // the check that found it missing, then at most four looks
    await settle();
    expect(looks.mock.calls.length).toBe(after);
    expect(vi.getTimerCount()).toBe(0);
  });
});
