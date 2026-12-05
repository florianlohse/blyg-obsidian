import { describe, expect, it } from "vitest";
import { MAX_PHOTOS, photosOf } from "../../src/digest/photos";
import type { ReadingPost } from "../../src/studio/reading";

// The pictures the Daily may draw for a post: the reader's own rewriter decides, so the same rules hold (http(s) only, relative addresses resolved, the owner's Studio trusted). Fixtures are invented.
const post = (html: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: "p".repeat(24), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2030-03-10T10:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: html, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});

describe("photosOf", () => {
  it("lists the http(s) pictures in order, with their alt text and host, without repeats", () => {
    const p = post('<p>x</p><img src="https://img.example.com/a.png" alt="A boat"><img src="https://img.example.com/a.png" alt="again"><img src="http://other.example.org/b.jpg">');
    expect(photosOf(p, null)).toEqual([
      { src: "https://img.example.com/a.png", alt: "A boat", host: "img.example.com", trusted: false },
      { src: "http://other.example.org/b.jpg", alt: "", host: "other.example.org", trusted: false },
    ]);
  });
  it("resolves an address relative to the post's own page", () => {
    const p = post('<img src="/media/c.png" alt="c">', { sourceUrl: "https://one.example.com/post/1" });
    expect(photosOf(p, null)[0]?.src).toBe("https://one.example.com/media/c.png");
  });
  it("never offers what the reader would not load: data:, javascript:, file: and a relative address without a page", () => {
    const p = post('<img src="data:image/png;base64,AAAA"><img src="javascript:alert(1)"><img src="file:///etc/passwd"><img src="rel/d.png">', { sourceUrl: null, origin: null });
    expect(photosOf(p, null)).toEqual([]);
  });
  it("marks the owner's own Studio's pictures as trusted", () => {
    const p = post('<img src="https://studio.example.net/m/1.png" alt="">');
    expect(photosOf(p, "https://studio.example.net")[0]?.trusted).toBe(true);
    expect(photosOf(post('<img src="https://studio.example.net/m/1.png" alt="">'), "https://elsewhere.example.net")[0]?.trusted).toBe(false);
  });
  it("reads pictures through markup the reader rewrites: odd case, odd quoting, an image inside a link", () => {
    const p = post("<a href='https://x.example.com/'><IMG SRC=\"https://img.example.com/e.png?a=1&amp;b=2\" ALT='it&#39;s'></a>");
    expect(photosOf(p, null)).toEqual([{ src: "https://img.example.com/e.png?a=1&b=2", alt: "it's", host: "img.example.com", trusted: false }]);
  });
  it("reads nothing from a post with no picture, and caps a post of very many", () => {
    expect(photosOf(post("<p>words only</p>"), null)).toEqual([]);
    const many = Array.from({ length: MAX_PHOTOS + 5 }, (_, i) => `<img src="https://img.example.com/${i}.png">`).join("");
    expect(photosOf(post(many), null)).toHaveLength(MAX_PHOTOS);
  });
  it("answers again for another Studio origin (the memo is per origin)", () => {
    const p = post('<img src="https://studio.example.net/m/1.png">');
    expect(photosOf(p, null)[0]?.trusted).toBe(false);
    expect(photosOf(p, "https://studio.example.net")[0]?.trusted).toBe(true);
  });
});
