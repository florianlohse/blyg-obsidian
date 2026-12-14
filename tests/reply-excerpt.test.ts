import { describe, expect, it } from "vitest";
import { ownReplyExcerptOf, replyExcerptOf } from "../src/ui/readerExcerpt";
import type { ReadingPost } from "../src/studio/reading";

const post = (contentHtml: string): ReadingPost => ({ contentHtml } as unknown as ReadingPost);
const quote = '<blockquote class="blyg-transclusion" data-blyg-id="a1"><p>The parent said this.</p></blockquote>';

describe("#213 reply excerpts show the reply's own words", () => {
  it("skips the quoted parent in a reply from a followed blyg", () => {
    expect(replyExcerptOf(post(`${quote}<p>My answer.</p>`))).toBe("My answer.");
  });
  it("keeps the quote when the reply is only a quote", () => {
    expect(replyExcerptOf(post(quote))).toBe("The parent said this.");
  });
  it("skips quote lines and directives in your own reply's Markdown", () => {
    expect(ownReplyExcerptOf("![[a1]]\n> The parent said this.\n\nMy answer.")).toBe("My answer.");
  });
  it("keeps the quote lines of an own reply that has nothing else", () => {
    expect(ownReplyExcerptOf("> The parent said this.")).toContain("The parent said this.");
  });
});
