// #254: the note made from today's headlines and links.
import { describe, expect, it } from "vitest";
import { editionLinksNote } from "../../src/digest/linksNote";

const day = new Date(2026, 11, 16, 7, 0);
const now = new Date(2026, 11, 16, 14, 5);

describe("editionLinksNote", () => {
  it("lists each story's headline and a link per post, then the other posts", () => {
    const n = editionLinksNote(day, now, [{ headline: "A big day", posts: [{ title: "First words", url: "https://a.example/p/1", blyg: "Blog A", author: "Ann" }, { title: "No page", url: null, blyg: "Blog B", author: null }] }], [{ title: "Alone", url: "https://c.example/x", blyg: "Blog C", author: null }]);
    expect(n.name).toBe("Daily 2026-12-16 links");
    expect(n.text).toBe([
      "# The Daily, 2026-12-16",
      "",
      "Saved from the Daily on 2026-12-16 14:05. Headlines and links only: the posts' texts stay with their authors.",
      "",
      "## A big day",
      "",
      "- [First words](https://a.example/p/1) — Blog A · Ann",
      "- No page — Blog B",
      "",
      "## Other posts",
      "",
      "- [Alone](https://c.example/x) — Blog C",
      "",
    ].join("\n"));
  });
  it("cannot be broken by a stranger's brackets, line breaks or odd addresses", () => {
    const n = editionLinksNote(day, now, [{ headline: "# Heading\n[[x]]", posts: [{ title: "a](https://evil.example) [b", url: "javascript:alert(1)", blyg: "B]", author: null }, { title: "t", url: "https://a.example/p(1)", blyg: "B", author: null }] }], []);
    expect(n.text).not.toContain("](https://evil.example)");
    expect(n.text).not.toContain("javascript:");
    expect(n.text).not.toMatch(/\[\[/);
    expect(n.text).toContain("## # Heading x");
    expect(n.text).toContain("](https://a.example/p%281%29)");
  });
  it("names a second note of the same day, and an empty story and post", () => {
    const taken = new Set(["Daily 2026-12-16 links", "Daily 2026-12-16 links 2"]);
    const n = editionLinksNote(day, now, [{ headline: "", posts: [{ title: "", url: null, blyg: "", author: null }] }], [], (name) => taken.has(name));
    expect(n.name).toBe("Daily 2026-12-16 links 3");
    expect(n.text).toContain("## A story");
    expect(n.text).toContain("- (no text)");
    expect(n.text).not.toContain("Other posts");
  });
});
