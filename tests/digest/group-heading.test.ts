import { describe, expect, it } from "vitest";
import { GROUP_HEADING_MAX, groupHeading } from "../../src/digest/groupHeading";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 5: a group without a model line is headed by the topics of its members' own saved lines (no new AI request); else by keywords; last by the author's name. Invented fixtures.
let n = 0;
const post = (text: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2030-03-10T10:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Gia", authorUrl: null, sourceUrl: null, ...over,
});
const lines = (posts: ReadingPost[], ls: Array<string | undefined>): Record<string, string> => Object.fromEntries(posts.flatMap((p, i) => (ls[i] ? [[p.remoteId, ls[i]]] : [])));
const group = (posts: ReadingPost[], line = ""): { id: string; line: string; posts: ReadingPost[] } => ({ id: posts[0]?.remoteId ?? "g", line, posts });

describe("groupHeading", () => {
  it("the topics of the members' saved lines, in page order, a leading '<Author> on ' removed", () => {
    const ps = [post("one"), post("two"), post("three")];
    const h = groupHeading(group(ps), lines(ps, ["Gia on GUIs and undo", "Agent architectures", "Gia on LLM coding"]));
    expect(h).toBe("GUIs and undo, Agent architectures, LLM coding");
  });
  it("a repeated topic is named once", () => {
    const ps = [post("a"), post("b"), post("c")];
    expect(groupHeading(group(ps), lines(ps, ["Gardens", "gardens", "Beans"]))).toBe("Gardens, Beans");
  });
  it("more topics than fit end in ' · and N more', within the bound, never cut in the middle of a topic", () => {
    const topics = ["GUIs and undo", "Agent architectures", "LLM coding", "Kitchen gardens", "Plum cake recipes", "Pigeon netting", "Bean shoots", "Trains between cities"];
    const ps = topics.map((t) => post(t));
    const h = groupHeading(group(ps), lines(ps, topics));
    expect(h).toBe("GUIs and undo, Agent architectures, LLM coding, Kitchen gardens · and 4 more"); // the fifth topic would make it 95 characters
    expect(h.length).toBeLessThanOrEqual(GROUP_HEADING_MAX);
  });
  it("members without a line are skipped; the topics of the others are used", () => {
    const ps = [post("Words about beans and pigeons here."), post("two"), post("three")];
    expect(groupHeading(group(ps), lines(ps, [undefined, "Plum cake", "Bean shoots"]))).toBe("Plum cake, Bean shoots");
  });
  it("no lines at all: the members' keywords; none of them: the author's name", () => {
    const ps = [post("Seedlings went into the kitchen garden today."), post("The first bean shoots are up in the kitchen garden."), post("Netting over the bean rows in the garden.")];
    const h = groupHeading(group(ps), {});
    expect(h).not.toBe("Gia");
    expect(h.toLowerCase()).toMatch(/garden|kitchen|bean/);
    expect(h.toLowerCase()).not.toContain("gia"); // the author's name is not a keyword
    const bare = [post("12 34"), post("56 78"), post("90 11")];
    expect(groupHeading(group(bare), {})).toBe("Gia");
    const blygOnly = [post("12 34", { authorName: null }), post("56 78", { authorName: null }), post("90 11", { authorName: null })];
    expect(groupHeading(group(blygOnly), {})).toBe("Example blyg");
  });
  it("the model's line wins", () => {
    const ps = [post("a"), post("b"), post("c")];
    expect(groupHeading(group(ps, "Gia on her kitchen garden"), lines(ps, ["Gardens", "Beans", "Plum cake"]))).toBe("Gia on her kitchen garden");
  });
  it("a single overlong topic ends at a word with '…' and the whole heading stays within the bound", () => {
    const long = "A very long reflection about how the structure of small gardens shapes what people plant over the years and why";
    const ps = [post("a"), post("b"), post("c")];
    const one = groupHeading(group(ps), lines(ps, [long, undefined, undefined]));
    expect(one.length).toBeLessThanOrEqual(GROUP_HEADING_MAX);
    expect(one.endsWith("…")).toBe(true);
    expect(long.startsWith(one.slice(0, -1).trimEnd())).toBe(true);
    expect(long.charAt(one.slice(0, -1).trimEnd().length)).toBe(" "); // cut at a word
    const two = groupHeading(group(ps), lines(ps, [long, "Beans", "Plum cake"]));
    expect(two.length).toBeLessThanOrEqual(GROUP_HEADING_MAX);
    expect(two).toMatch(/…( · and 2 more)?$/);
  });
  it("the bound holds for any number of topics of any length", () => {
    for (const count of [1, 2, 5, 12]) {
      for (const len of [3, 20, 60, 120]) {
        const ps = Array.from({ length: count }, (_, i) => post(`t${i}`));
        const ts = ps.map((_, i) => `${"word ".repeat(Math.ceil(len / 5))}${i}`.slice(0, len + 1));
        expect(groupHeading(group(ps), lines(ps, ts)).length).toBeLessThanOrEqual(GROUP_HEADING_MAX);
      }
    }
  });
});
