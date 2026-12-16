// #266: the versions of a post you read.
import { describe, expect, it } from "vitest";
import { createPostVersions, hasVersions } from "../../src/app/postVersions";
import type { ReaderStudio } from "../../src/app/readerService";
import type { ReadingPost } from "../../src/studio/reading";
import { postEntries } from "../../src/ui/quickActions";

const post = { subscriptionId: "s1", remoteId: "r1", version: 3 } as ReadingPost;
function api(script: Record<string, (...a: unknown[]) => unknown>, build?: ReaderStudio) {
  const client = new Proxy({}, { get: (_t, name: string) => (...args: unknown[]) => script[name]?.(...args) });
  const studio: ReaderStudio = build ?? { ok: true, studio: { client: client as never, address: { origin: "https://s.example" } } };
  return createPostVersions({ build: () => studio }).postVersions();
}
const text: Record<number, string> = { 1: "one two", 2: "one two three", 3: "one four three" };

describe("postVersions", () => {
  it("offers nothing without a Studio", () => {
    expect(api({}, { ok: false, message: "x" })).toBeNull();
  });
  it("lists the versions, marks the current one", async () => {
    const got = await api({ importedHistory: () => ({ kind: "ok", value: { current: 3, withdrawn: false, entries: [{ version: 3, at: "a", note: null, generated: false }, { version: 2, at: "b", note: "n", generated: false }] } }) })?.history(post);
    expect(got).toEqual({ ok: true, value: [{ version: 3, at: "a", note: null, generated: false, current: true }, { version: 2, at: "b", note: "n", generated: false, current: false }] });
  });
  it("shows what a version changed against the one before, and the whole text for the first", async () => {
    const t = api({ importedVersion: (_s, _i, v) => ({ kind: "ok", value: { version: v as number, contentMd: text[v as number] ?? "", note: v === 3 ? "swapped" : null } }) });
    const c3 = await t?.changes(post, 3);
    expect(c3?.ok && c3.value).toMatchObject({ note: "swapped", first: false, diff: { identical: false } });
    expect(c3?.ok && c3.value.diff.addedWords).toBe(1);
    expect(c3?.ok && c3.value.diff.removedWords).toBe(1);
    const c1 = await t?.changes(post, 1);
    expect(c1?.ok && c1.value).toMatchObject({ first: true });
    expect(c1?.ok && c1.value.diff.addedWords).toBe(2);
  });
  it("says what went wrong", async () => {
    expect(await api({ importedHistory: () => ({ kind: "not-found" }) })?.history(post)).toEqual({ ok: false, message: "The Studio no longer holds this post." });
    expect((await api({ importedHistory: () => ({ kind: "forbidden" }) })?.history(post))?.ok).toBe(false);
    expect(await api({ importedVersion: () => { throw new Error("net"); } })?.changes(post, 2)).toEqual({ ok: false, message: "The Studio could not be reached." });
    const half = await api({ importedVersion: (_s, _i, v) => (v === 2 ? { kind: "ok", value: { version: 2, contentMd: "x", note: null } } : { kind: "error", status: 500, message: "down" }) })?.changes(post, 2);
    expect(half).toEqual({ ok: false, message: "down" });
  });
  it("is offered for a post with an earlier version only", () => {
    const p = (over: Partial<ReadingPost>): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "S", origin: null, remoteId: "r", kind: "fragment", withdrawn: false, version: 2, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });
    expect(hasVersions(p({}))).toBe(true);
    expect(hasVersions(p({ version: 1 }))).toBe(false);
    expect(hasVersions(p({ own: true }))).toBe(false);
    expect(postEntries(p({}), { versions: true }).map((e) => e.id)).toContain("versions");
    expect(postEntries(p({ version: 1 }), { versions: true }).map((e) => e.id)).not.toContain("versions");
  });
});
