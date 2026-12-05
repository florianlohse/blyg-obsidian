// Hub #336 (an earlier edition's standalone post keeps topic + separate byline, held or not), #202 (a cut line says it is cut), #352 (an image-only post is called what it is).
// Invented names and example.com addresses only.
import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { ItemView } from "obsidian";
import { drawPast } from "../../src/ui/DigestPast";
import type { PastEdition } from "../../src/digest/history";
import { clusterPosts } from "../../src/digest/cluster";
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

describe("#336 an earlier edition on the page: the same edition, a held post and a post the reader no longer holds", () => {
  type El = { text: string; tag: string; cls: Set<string>; children: El[]; all(): El[] };
  const held = post("<p>Lake swimming in autumn is underrated.</p>", "Ann");
  const gone = { id: "gone".padEnd(26, "x"), who: "Bo" };
  const draw = (rec: Partial<PastEdition>): El => {
    const root = new (ItemView as unknown as new () => { contentEl: El })().contentEl;
    const full: PastEdition = { id: Date.parse("2030-03-09T07:00:00Z"), at: 1, stories: [], singles: [held.remoteId, gone.id], sections: null, who: { [held.remoteId]: "Ann", [gone.id]: gone.who }, ...rec };
    drawPast(root as unknown as HTMLElement, full, new Map([[held.remoteId, held]]), { open: () => undefined, section: () => undefined, go: () => undefined });
    return root;
  };
  const rows = (root: El): El[] => root.all().filter((e) => e.cls.has("blyg-story-mixed"));
  const textsOf = (r: El): string[] => r.all().map((e) => e.text).filter((t) => t !== "");
  it("a saved 'Author on topic' line: topic as the headline, the author once below, for the held post and for the missing one; the status stays on the missing one", () => {
    const [h, g] = rows(draw({ lines: { [held.remoteId]: "Ann on lake swimming", [gone.id]: "Bo on harbour lights" } }));
    expect(textsOf(h as El)).toEqual(["Lake swimming", "by Ann"]);
    expect(textsOf(g as El)).toEqual(["Harbour lights", "by Bo", "(no longer in the reader's list)"]);
  });
  it("older records without a line or an author still render readably, with the status where it applies", () => {
    const [h, g] = rows(draw({ lines: {}, who: { [held.remoteId]: "Ann" } }));
    expect(textsOf(h as El)).toEqual(["by Ann"]);
    expect(textsOf(g as El)).toEqual(["A post", "(no longer in the reader's list)"]);
    const [, g2] = rows(draw({ lines: { [gone.id]: "Bo on harbour lights" }, who: {} }));
    expect(textsOf(g2 as El)).toEqual(["Bo on harbour lights", "(no longer in the reader's list)"]);
  });
});
