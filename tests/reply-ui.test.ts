// #503: Reply is the primary action; its availability and wording.
import { describe, expect, it } from "vitest";
import { replyOffReason, replyTitleOf } from "../src/ui/readerReplyUi";
import type { ReadingPost } from "../src/studio/reading";

const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://b.example", remoteId: "a1", kind: "fragment", withdrawn: false, version: 1, ...over } as ReadingPost);

describe("reply availability (both Reply buttons share it)", () => {
  it("works for a fetched post of a followed blyg", () => expect(replyOffReason(post(), true)).toBeNull());
  it("is off for a withdrawn post, and says why", () => expect(replyOffReason(post({ withdrawn: true }), true)).toMatch(/withdrawn/));
  it("is off while the Studio has not fetched the post", () => expect(replyOffReason(post(), false)).toMatch(/not fetched/));
  it("works for a post of a blyg you do not follow (the reply answers it, without a quote)", () => expect(replyOffReason(post({ subscriptionId: "" }), true)).toBeNull());
  it("words: quoting only while a passage is selected", () => {
    expect(replyTitleOf(post(), true)).toMatch(/quotes exactly/);
    expect(replyTitleOf(post(), false)).toMatch(/answers this post/);
    expect(replyTitleOf(post({ own: true }), true)).toMatch(/Your own post/);
  });
});
