// #264: a post of a followed blyg in a hopper, from the Reader.
import { describe, expect, it } from "vitest";
import { createPostHoppers, hopperable } from "../../src/app/postHoppers";
import type { ReaderStudio } from "../../src/app/readerService";
import type { ReadingPost } from "../../src/studio/reading";
import { postEntries } from "../../src/ui/quickActions";

const post = { subscriptionId: "s1", remoteId: "r1" } as ReadingPost;
const hopper = { id: "h1", name: "Reading", slug: "reading", public: false };
function api(script: Record<string, (...a: unknown[]) => unknown>, build?: ReaderStudio) {
  const calls: unknown[][] = [];
  const client = new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return script[name]?.(...args); } });
  const studio: ReaderStudio = build ?? { ok: true, studio: { client: client as never, address: { origin: "https://s.example" } } };
  return { host: createPostHoppers({ build: () => studio }), calls };
}

describe("postHoppers", () => {
  it("offers nothing without a Studio", () => {
    expect(api({}, { ok: false, message: "x" }).host.postHoppers()).toBeNull();
  });
  it("lists the hoppers and says what a failure was", async () => {
    expect(await api({ listHoppers: () => ({ kind: "ok", value: [hopper] }) }).host.postHoppers()?.list()).toEqual({ ok: true, value: [hopper] });
    const forbidden = await api({ listHoppers: () => ({ kind: "forbidden" }) }).host.postHoppers()?.list();
    expect(forbidden?.ok === false && forbidden.message).toContain("owner:manage");
    expect(await api({ listHoppers: () => { throw new Error("net"); } }).host.postHoppers()?.list()).toEqual({ ok: false, message: "The Studio could not be reached." });
  });
  it("asks whether a hopper holds the post, and is not sure of a no when the walk was cut short", async () => {
    const t = api({ hopperHolds: (_h, _s, _r) => ({ kind: "ok", value: { held: false, complete: false } }) });
    expect(await t.host.postHoppers()?.holds(hopper, post)).toEqual({ ok: true, value: { held: false, known: false } });
    expect(t.calls[0]).toEqual(["hopperHolds", "h1", "s1", "r1"]);
    expect(await api({ hopperHolds: () => ({ kind: "ok", value: { held: true, complete: false } }) }).host.postHoppers()?.holds(hopper, post)).toEqual({ ok: true, value: { held: true, known: true } });
  });
  it("adds and removes with the post's own blyg, and says a refusal", async () => {
    const t = api({ addToHopper: () => ({ kind: "ok", value: null }), removeFromHopper: () => ({ kind: "error", status: 500, message: "down" }) });
    expect(await t.host.postHoppers()?.set(hopper, post, true)).toEqual({ ok: true, value: null });
    expect(await t.host.postHoppers()?.set(hopper, post, false)).toEqual({ ok: false, message: "down" });
    expect(t.calls).toEqual([["addToHopper", "h1", "r1", "s1"], ["removeFromHopper", "h1", "r1", "s1"]]);
  });
});

describe("the menu entry", () => {
  const p = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "S", origin: null, remoteId: "r1", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });
  it("is offered for a post of a blyg you read, only where the surface can do it", () => {
    expect(postEntries(p(), { hopper: true }).map((e) => e.id)).toContain("hopper");
    expect(postEntries(p()).map((e) => e.id)).not.toContain("hopper");
    expect(postEntries(p({ own: true }), { hopper: true }).map((e) => e.id)).not.toContain("hopper");
    expect(postEntries(p({ withdrawn: true }), { hopper: true }).map((e) => e.id)).not.toContain("hopper");
    expect(postEntries(p(), { hopper: true, fetched: false }).map((e) => e.id)).not.toContain("hopper");
    expect(hopperable(p({ subscriptionId: "" }), true)).toBe(false);
  });
});
