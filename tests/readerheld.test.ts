// #323 / #329: whether the Studio holds a post, kept current at natural moments (one request each, no timer).
import { describe, expect, it, vi } from "vitest";
import { adoptFollow, settleFollow, isFetched, recheckDue } from "../src/ui/readerHeld";
import { drawFollowNote } from "../src/ui/readerFollow";
import type { ReadingPost } from "../src/studio/reading";

const BLYG = "https://your-blyg.example.com/";
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "", subscriptionTitle: "", origin: BLYG, remoteId: "r1", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });

describe("after a follow (#323)", () => {
  it("adopts the subscription and reports an imported post", async () => {
    const host = { subscriptionOf: vi.fn(async () => "sub-1"), isImported: vi.fn(async () => true) };
    const got = await adoptFollow(host, post());
    expect(got?.post.subscriptionId).toBe("sub-1");
    expect(got?.imported).toBe(true);
    expect(host.subscriptionOf).toHaveBeenCalledTimes(1);
  });
  it("a pending import is reported false, so Reply is not enabled for it", async () => {
    const got = await adoptFollow({ subscriptionOf: async () => "sub-1", isImported: async () => false }, post());
    expect(got?.imported).toBe(false);
  });
  it("changes nothing when the Studio does not read the blyg yet, or cannot be asked", async () => {
    expect(await adoptFollow({ subscriptionOf: async () => null, isImported: async () => true }, post())).toBeNull();
    expect(await adoptFollow({ subscriptionOf: async () => { throw new Error("x"); }, isImported: async () => true }, post())).toBeNull();
    expect(await adoptFollow({ isImported: async () => true }, post())).toBeNull();
  });
  it("leaves a post that is already held, and an unreadable origin, alone", async () => {
    const host = { subscriptionOf: vi.fn(async () => "sub-1"), isImported: async () => true };
    expect(await adoptFollow(host, post({ subscriptionId: "s" }))).toBeNull();
    expect(await adoptFollow(host, post({ origin: null }))).toBeNull();
    expect(host.subscriptionOf).not.toHaveBeenCalled();
  });
  it("the follow row calls onFollowed once for a followed or already-followed answer, never for a problem", async () => {
    for (const [kind, called] of [["followed", 1], ["already", 1], ["problem", 0]] as const) {
      const cb = vi.fn();
      const el = (): unknown => ({ createDiv: el, createSpan: el, createEl: () => ({ ...(el() as object), addEventListener: (_: string, h: () => void) => handlers.push(h), setText() {}, remove() {}, disabled: false }), setText() {} });
      const handlers: Array<() => void> = [];
      const out = kind === "problem" ? { kind, message: "no" } : { kind, title: "T" };
      drawFollowNote(el() as HTMLElement, post(), { openFollowed() {}, followBlyg: async () => out }, cb);
      handlers.forEach((h) => h());
      await new Promise((r) => setTimeout(r, 0));
      expect(cb).toHaveBeenCalledTimes(called);
    }
  });
});

describe("a refused read mark before the follow (#323)", () => {
  it("is dropped once the follow is adopted, so the stale token note goes", async () => {
    const dropFailure = vi.fn();
    const mem = { notFetched: new Set<string>(), checked: new Map<string, number>(), mentions: new Map(), dropFailure };
    const got = await settleFollow({ subscriptionOf: async () => "sub-1", isImported: async () => true }, post(), (p) => p.remoteId, mem);
    expect(got?.subscriptionId).toBe("sub-1");
    expect(dropFailure).toHaveBeenCalledTimes(1);
  });
  it("is kept when nothing new is known", async () => {
    const dropFailure = vi.fn();
    const mem = { notFetched: new Set<string>(), checked: new Map<string, number>(), mentions: new Map(), dropFailure };
    await settleFollow({ subscriptionOf: async () => null, isImported: async () => true }, post(), (p) => p.remoteId, mem);
    expect(dropFailure).not.toHaveBeenCalled();
  });
});

describe("a post flagged not fetched (#329)", () => {
  it("is fetched once the list holds it", () => {
    expect(isFetched(true, true)).toBe(true);
    expect(isFetched(true, false)).toBe(false);
    expect(isFetched(false, false)).toBe(true);
  });
  it("is asked about once at first, and again only for a flagged post after a quiet time", () => {
    expect(recheckDue(false, undefined, 1000)).toBe(true);
    expect(recheckDue(false, 0, 999999)).toBe(false);
    expect(recheckDue(true, 0, 1000)).toBe(false);
    expect(recheckDue(true, 0, 60000)).toBe(true);
  });
});
