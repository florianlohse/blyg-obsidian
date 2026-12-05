// Characterization of the reader's one-off Studio questions (app/readerLookups.ts), pinned as they behaved inside readerHost() in main.ts.
import { describe, expect, it } from "vitest";
import { createReaderLookups } from "../../src/app/readerLookups";
import type { ReaderStudio } from "../../src/app/readerService";
import type { StudioClient } from "../../src/studio/client";
import type { ReadingPost } from "../../src/studio/reading";
import type { StudioResult } from "../../src/studio/types";

const ok = <T>(value: T): StudioResult<T> => ({ kind: "ok", value });
type Script = Partial<{ [K in keyof StudioClient]: (...args: Parameters<StudioClient[K]>) => unknown }>;
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "S", origin: null, remoteId: "p1", kind: "fragment", withdrawn: false, version: 1, ...over }) as ReadingPost;

function setup(script: Script, build?: ReaderStudio) {
  const calls: string[] = [];
  const opened: string[] = [];
  const client = new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => { calls.push(name); const fn = (script as Record<string, (...a: unknown[]) => unknown>)[name]; if (!fn) throw new Error(`unscripted ${name}`); return fn(...args); } }) as StudioClient;
  const studio: ReaderStudio = build ?? { ok: true, studio: { client, address: { origin: "https://studio.example.com" } } };
  const lookups = createReaderLookups({ build: () => studio, now: () => 5, openWeb: (u) => opened.push(u) });
  return { lookups, calls, opened };
}
const noStudio: ReaderStudio = { ok: false, message: "Connect a Studio first." };

describe("isImported", () => {
  it("is true when the Studio holds the post, false when it does not, null when it cannot say", async () => {
    expect(await setup({ getImported: () => ok({}) }).lookups.isImported(post())).toBe(true);
    expect(await setup({ getImported: () => ({ kind: "not-found" }) }).lookups.isImported(post())).toBe(false);
    expect(await setup({ getImported: () => ({ kind: "error", status: 503, message: "down" }) }).lookups.isImported(post())).toBeNull();
    expect(await setup({ getImported: () => { throw new Error("net"); } }).lookups.isImported(post())).toBeNull();
    expect(await setup({}, noStudio).lookups.isImported(post())).toBeNull();
  });
  it("asks nothing for a post without a blyg", async () => {
    const t = setup({});
    expect(await t.lookups.isImported(post({ subscriptionId: "" }))).toBe(false);
    expect(t.calls).toEqual([]);
  });
});

describe("resyncBlyg", () => {
  it("says what went wrong, in words", async () => {
    expect(await setup({ resyncSubscription: () => ok({ changed: 1 }) }).lookups.resyncBlyg(post())).toEqual({ ok: true });
    const denied = await setup({ resyncSubscription: () => ({ kind: "forbidden", message: "no" }) }).lookups.resyncBlyg(post());
    expect(denied.ok).toBe(false);
    expect("message" in denied && denied.message).toContain("owner:manage");
    expect(await setup({ resyncSubscription: () => ({ kind: "error", status: 500, message: "boom" }) }).lookups.resyncBlyg(post())).toEqual({ ok: false, message: "boom" });
    expect(await setup({ resyncSubscription: () => { throw new Error("net"); } }).lookups.resyncBlyg(post())).toEqual({ ok: false, message: "The Studio could not be reached." });
    expect(await setup({}, noStudio).lookups.resyncBlyg(post())).toEqual({ ok: false, message: "Connect a Studio first." });
  });
});

describe("myItems", () => {
  const items = [{ id: "i1", contentMd: "hello <b>world</b> & more" }] as never;
  it("keeps the list for the session: only 'fresh' reads again, 'cached' never asks", async () => {
    let n = 0;
    const t = setup({ listItems: () => (n++, ok({ items, complete: true, unreadable: 0 })) });
    expect(await t.lookups.myItems("cached")).toEqual([]);
    expect(await t.lookups.myItems("ask")).toBe(items);
    expect(await t.lookups.myItems("ask")).toBe(items);
    expect(await t.lookups.myItems("cached")).toBe(items);
    expect(n).toBe(1);
    await t.lookups.myItems("fresh");
    expect(n).toBe(2);
  });
  it("returns nothing, and remembers nothing, when the read fails", async () => {
    let fail = true;
    const t = setup({ listItems: () => (fail ? { kind: "error", status: 500, message: "x" } : ok({ items, complete: true, unreadable: 0 })) });
    expect(await t.lookups.myItems("ask")).toEqual([]);
    fail = false;
    expect(await t.lookups.myItems("ask")).toBe(items);
    expect(await setup({}, noStudio).lookups.myItems("ask")).toEqual([]);
  });
});

describe("ownExcerpt", () => {
  it("uses the already listed working copy without a request, markup stripped", async () => {
    const t = setup({ listItems: () => ok({ items: [{ id: "i1", contentMd: "Hello <b>world</b>" }] as never, complete: true, unreadable: 0 }) });
    await t.lookups.myItems("ask");
    const text = await t.lookups.ownExcerpt("i1");
    expect(text).toContain("Hello");
    expect(text).not.toContain("<b>");
    expect(t.calls).toEqual(["listItems"]);
  });
  it("asks for the item when it was not listed, and gives null when it cannot", async () => {
    const t = setup({ getItem: () => ok({ contentMd: "From the item", published: null } as never) });
    expect(await t.lookups.ownExcerpt("zz")).toContain("From the item");
    expect(await setup({ getItem: () => ({ kind: "error", status: 500, message: "x" }) }).lookups.ownExcerpt("zz")).toBeNull();
    expect(await setup({}, noStudio).lookups.ownExcerpt("zz")).toBeNull();
  });
});

describe("openQuotedItem", () => {
  it("opens only an http(s) address", async () => {
    const good = setup({ peekItem: () => ok({ url: "https://blyg.example.com/a" } as never) });
    expect(await good.lookups.openQuotedItem("https://o.example.com", "x")).toBe(true);
    expect(good.opened).toEqual(["https://blyg.example.com/a"]);
    const bad = setup({ peekItem: () => ok({ url: "javascript:alert(1)" } as never) });
    expect(await bad.lookups.openQuotedItem("https://o.example.com", "x")).toBe(false);
    expect(bad.opened).toEqual([]);
    expect(await setup({}, noStudio).lookups.openQuotedItem("o", "x")).toBe(false);
  });
});

describe("mentionPost", () => {
  it("gives null for a mention that names no source, without asking the Studio", async () => {
    const t = setup({});
    expect(await t.lookups.mentionPost({ sourceOrigin: "", sourceId: "" } as never, [])).toBeNull();
    expect(t.calls).toEqual([]);
  });
});
