// #270: a new post that links to the post you are reading.
import { describe, expect, it } from "vitest";
import { createReaderLink, linkBody, linkable } from "../../src/app/readerLink";
import type { ReadingPost } from "../../src/studio/reading";
import { postEntries } from "../../src/ui/quickActions";

const p = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "Blog A", origin: null, remoteId: "01hzzzzzzzzzzzzzzzzzzzzzzz", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });

describe("linkBody", () => {
  it("is a native link with the blyg's name and the opening words, then room to write", () => {
    expect(linkBody(p(), "A fine start")).toBe("[[01hzzzzzzzzzzzzzzzzzzzzzzz | Blog A: A fine start]]\n\n");
    expect(linkBody(p({ subscriptionTitle: "" }), "A fine start")).toBe("[[01hzzzzzzzzzzzzzzzzzzzzzzz | A fine start]]\n\n");
    expect(linkBody(p({ subscriptionTitle: "" }), "")).toBe("[[01hzzzzzzzzzzzzzzzzzzzzzzz]]\n\n");
  });
  it("keeps a label free of the characters that would end the link", () => {
    expect(linkBody(p(), "a ]] b | c")).not.toMatch(/\]\].*\]\]/s);
  });
});

describe("createReaderLink", () => {
  const rig = () => {
    const made: string[] = [];
    const said: string[] = [];
    return { made, said, link: createReaderLink({ excerpt: () => "Words", createFragment: async (b) => void made.push(b), notify: (t) => void said.push(t) }) };
  };
  it("makes a fragment with the link", async () => {
    const r = rig();
    await r.link(p());
    expect(r.made).toEqual(["[[01hzzzzzzzzzzzzzzzzzzzzzzz | Blog A: Words]]\n\n"]);
  });
  it("refuses an own, a withdrawn and an unheld post, with a sentence", async () => {
    const r = rig();
    for (const bad of [p({ own: true }), p({ withdrawn: true }), p({ subscriptionId: "" })]) await r.link(bad);
    expect(r.made).toEqual([]);
    expect(r.said).toHaveLength(3);
    expect(linkable(p())).toBe(true);
  });
});

describe("the menu entry", () => {
  it("is offered where the surface can do it", () => {
    expect(postEntries(p(), { link: true }).map((e) => e.id)).toContain("link");
    expect(postEntries(p()).map((e) => e.id)).not.toContain("link");
    expect(postEntries(p({ own: true }), { link: true }).map((e) => e.id)).not.toContain("link");
  });
});
