import { describe, expect, it } from "vitest";
import { pageOf, previewSourceDeps } from "../src/app/previewSources";
import type { ReadingPost } from "../src/studio/reading";

const post = (sourceUrl: string | null): ReadingPost => ({ remoteId: "a1", sourceUrl } as unknown as ReadingPost);

describe("#217 sources of a quote's preview", () => {
  it("opens only an http(s) page", () => {
    expect(pageOf(post("https://example.com/p/a1"))).toBe("https://example.com/p/a1");
    expect(pageOf(post("javascript:alert(1)"))).toBeNull();
    expect(pageOf(post(null))).toBeNull();
    expect(pageOf(null)).toBeNull();
  });

  it("says what is there: a held post with a page, a held post without one, a post the Reader does not hold", async () => {
    const held = new Map<string, ReadingPost>([["a1", post("https://example.com/p/a1")], ["b2", post(null)]]);
    const deps = previewSourceDeps({ known: (id) => Promise.resolve(held.get(id) ?? null), showPost: () => Promise.resolve(true) });
    expect(await deps.sourceOf("a1")).toEqual({ url: "https://example.com/p/a1", inReader: true });
    expect(await deps.sourceOf("b2")).toEqual({ url: null, inReader: true });
    expect(await deps.sourceOf("zz")).toEqual({ url: null, inReader: false });
    expect(await deps.openInReader("zz")).toBe(false);
    expect(await deps.openInReader("a1")).toBe(true);
  });
});
