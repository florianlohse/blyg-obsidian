// Hub #336 (an earlier edition's standalone post keeps topic + separate byline, held or not), #202 (a cut line says it is cut), #352 (an image-only post is called what it is).
// Invented names and example.com addresses only.
import { describe, expect, it } from "vitest";
import { clusterPosts } from "../../src/digest/cluster";
import { digestChecks } from "../../src/digest/checks";
import { contentLine, pastLine } from "../../src/digest/singleLine";
import { isImageOnly } from "../../src/digest/quotes";
import { MAX_LINE_CHARS, plainLine } from "../../src/digest/sections";
import type { ReadingPost } from "../../src/studio/reading";

let n = 0;
const post = (html: string, author: string | null = "Ann"): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `ip${++n}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2030-03-12T10:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: html, contentMd: "", authorName: author, authorUrl: null, sourceUrl: null,
});

describe("#336 an earlier edition's standalone line (pastLine)", () => {
  it("a saved 'Author on topic' line gives the topic as the headline and the author once below it", () => {
    expect(pastLine("Ann on lake swimming in autumn", "Ann")).toEqual({ head: "Lake swimming in autumn", by: "by Ann" });
  });
  it("a line that does not start with the author is shown as it is, with the byline", () => {
    expect(pastLine("Lake swimming in autumn", "Ann")).toEqual({ head: "Lake swimming in autumn", by: "by Ann" });
  });
  it("older records: no line shows the author as the headline, no author shows the line, neither shows 'A post'; never a doubled author", () => {
    expect(pastLine(undefined, "Ann")).toEqual({ head: "Ann", by: "" });
    expect(pastLine("Ann on tea", undefined)).toEqual({ head: "Ann on tea", by: "" });
    expect(pastLine(undefined, undefined)).toEqual({ head: "A post", by: "" });
  });
});

describe("#202 a line cut at the cap says so", () => {
  it("an over-long line ends with an ellipsis (or a sentence end), within the cap; a short one is untouched", () => {
    const out = plainLine("Ann on a new Brazilian jiu-jitsu movie about a coach and his oldest student returning to the mat", "Ann");
    expect(out.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
    expect(out.endsWith("…")).toBe(true);
    expect(out.startsWith("Ann on a new Brazilian")).toBe(true);
    expect(plainLine("Ann on lake swimming", "Ann")).toBe("Ann on lake swimming");
  });
});

describe("#352 image-only posts", () => {
  const img = '<p><img src="https://img.example.com/a.png" alt="x"></p>';
  it("is image-only when there are no words and an image; not for text, a text with an image, or an empty post", () => {
    expect(isImageOnly(post(img))).toBe(true);
    expect(isImageOnly(post(`${img}<p>Caption words</p>`))).toBe(false);
    expect(isImageOnly(post("<p>Words only</p>"))).toBe(false);
    expect(isImageOnly(post("<p></p>"))).toBe(false);
  });
  it("a single image-only post's line says 'Image post'; an ordinary one is unchanged", () => {
    expect(contentLine(post(img))).toBe("Image post");
    expect(contentLine(post("<p>Words only here.</p>"))).toBe("Words only here.");
  });
  it("a story made only of image posts is not headed '(no text)' or an empty-sounding line", () => {
    const c = clusterPosts([post(img, "Ann"), post(img, "Ann")]);
    for (const x of c) expect(x.headline).not.toBe("(no text)");
    expect(c.every((x) => /image post/i.test(x.headline))).toBe(true);
  });
});
