// #261: searching the followed posts from the Reader.
import { describe, expect, it } from "vitest";
import { createPostSearch, hitOf, type PostHit } from "../../src/app/readerSearchLookup";
import type { ReaderStudio } from "../../src/app/readerService";
import type { ReadingPost } from "../../src/studio/reading";
import type { StudioHit } from "../../src/studio/types";

const hit = (over: Partial<StudioHit> = {}): StudioHit => ({ id: "p1", kind: "fragment", version: 2, label: "Label", excerpt: "A **bold** start", source: "imported", subscriptionId: "s1", sourceTitle: "Blog A", ...over });
function setup(script: Record<string, (...a: unknown[]) => unknown>, build?: ReaderStudio) {
  const calls: unknown[][] = [];
  const client = new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return script[name]?.(...args); } });
  const studio: ReaderStudio = build ?? { ok: true, studio: { client: client as never, address: { origin: "https://s.example" } } };
  return { search: createPostSearch({ build: () => studio }), calls };
}

describe("hitOf", () => {
  it("makes a row of an imported hit and drops the owner's own items", () => {
    expect(hitOf(hit())).toMatchObject({ id: "p1", subscriptionId: "s1", title: "A bold start", detail: "Blog A · fragment" });
    expect(hitOf(hit({ source: "mine", subscriptionId: null }))).toBeNull();
  });
});

describe("searchPosts", () => {
  it("asks the Studio for imported items only, and waits for two letters", async () => {
    const t = setup({ search: () => ({ kind: "ok", value: { items: [hit(), hit({ id: "m", source: "mine", subscriptionId: null })] } }) });
    expect(await t.search.searchPosts("a")).toEqual({ ok: true, hits: [] });
    expect(t.calls).toEqual([]);
    const r = await t.search.searchPosts("  graph ");
    expect(t.calls[0]).toEqual(["search", { q: "graph", source: "imported", limit: 25 }]);
    expect(r.ok && r.hits.map((h) => h.id)).toEqual(["p1"]);
  });
  it("says what went wrong", async () => {
    expect(await setup({}, { ok: false, message: "Connect a Studio first." }).search.searchPosts("graph")).toEqual({ ok: false, message: "Connect a Studio first." });
    expect((await setup({ search: () => ({ kind: "forbidden" }) }).search.searchPosts("graph")).ok).toBe(false);
    expect(await setup({ search: () => ({ kind: "error", status: 500, message: "down" }) }).search.searchPosts("graph")).toEqual({ ok: false, message: "down" });
    expect(await setup({ search: () => { throw new Error("net"); } }).search.searchPosts("graph")).toEqual({ ok: false, message: "The Studio could not be reached." });
  });
});

describe("postOfHit", () => {
  const h: PostHit = { id: "p1", subscriptionId: "s1", title: "t", detail: "d", version: 2, kind: "fragment", sourceTitle: "Blog A" };
  it("opens the post the Reader holds, without a request", async () => {
    const held = { subscriptionId: "s1", remoteId: "p1" } as ReadingPost;
    const t = setup({});
    expect(await t.search.postOfHit(h, [held])).toBe(held);
    expect(t.calls).toEqual([]);
  });
  it("reads an older post from the Studio", async () => {
    const t = setup({ getImported: () => ({ kind: "ok", value: { id: "p1", kind: "thread", version: 3, state: "current", contentHtml: "<p>x</p>", contentMd: "x" } }) });
    expect(await t.search.postOfHit(h, [])).toMatchObject({ subscriptionId: "s1", subscriptionTitle: "Blog A", remoteId: "p1", kind: "thread", version: 3, readVersion: null, contentHtml: "<p>x</p>" });
    expect(await setup({ getImported: () => ({ kind: "not-found" }) }).search.postOfHit(h, [])).toBeNull();
  });
});
