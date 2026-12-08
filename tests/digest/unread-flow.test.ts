import { describe, expect, it } from "vitest";
import { vi } from "vitest";

vi.mock("obsidian", async () => (await import("./fakeObsidian")).fakeObsidian());

import { drawToc, progressOf, TOC_OPEN_MAX, type TocEntry } from "../../src/ui/DigestToc";
import { DigestWalk } from "../../src/ui/readerSteps";
import { isUnread, type ReadingPost } from "../../src/studio/reading";
import { BlygDailyView } from "../../src/ui/DigestView";

// The Contents' reading flow: "N of M posts read", and "Read K unread posts" that opens the first unread post of the page and turns on "Unread only".
type El = { text: string; tag: string; cls: Set<string>; attrs: Record<string, string>; children: El[]; click(): void; all(): El[] };
const post = (id: string, read: boolean): ReadingPost =>
  ({ subscriptionId: "s", subscriptionTitle: "S", origin: "https://a.example/", remoteId: id, kind: "fragment", withdrawn: false, version: 1, readVersion: read ? 1 : null }) as unknown as ReadingPost;
const root = (): El => new (BlygDailyView as unknown as new (l: unknown, h: unknown) => { contentEl: El })({}, {}).contentEl;
const byCls = (r: El, c: string): El | undefined => r.all().find((e) => e.cls.has(c));

const draw = (entries: TocEntry[], order: ReadingPost[], opened: Array<{ p: ReadingPost; walk: DigestWalk }> = [], walk = new DigestWalk()): El => {
  const r = root();
  const cont = { next: () => order.find(isUnread) ?? null, open: (p: ReadingPost) => { walk.skipRead = true; opened.push({ p, walk }); } };
  drawToc(r as never, entries, () => undefined, cont);
  return r;
};

describe("Contents: progress line and the unread action", () => {
  const a = post("a", true), b = post("b", false), c = post("c", false), d = post("d", true);
  const entries: TocEntry[] = [{ name: "One", count: 3, posts: [a, b, c] }, { name: "Two", count: 2, posts: [c, d] }];

  it("says 'N of M posts read', counting each post once even when it sits in two sections", () => {
    expect(progressOf(entries)).toEqual({ unread: 2, total: 4 });
    const r = draw(entries, [a, b, c, d]);
    expect(byCls(r, "blyg-toc-progress-text")?.text).toBe("2 of 4 posts read");
    expect(r.all().filter((e) => e.cls.has("blyg-toc-count")).map((e) => e.text)).toEqual(["2/3", "1/2"]); // the rows stay unread/total
  });
  it("counts a story member that also appears as a single post once", () => {
    const dup = [{ name: "Stories", count: 2, posts: [a, b] }, { name: "Singles", count: 2, posts: [b, d] }];
    expect(progressOf(dup)).toEqual({ unread: 1, total: 3 });
  });
  it("uses singular and plural in the line and on the button", () => {
    const one = draw([{ name: "Only", count: 1, posts: [b] }], [b]);
    expect(byCls(one, "blyg-toc-progress-text")?.text).toBe("0 of 1 post read");
    expect(byCls(one, "blyg-toc-continue")?.text).toBe("Read 1 unread post");
    const many = draw(entries, [a, b, c, d]);
    expect(byCls(many, "blyg-toc-continue")?.text).toBe("Read 2 unread posts");
  });
  it("hides the button when every post is read", () => {
    const r = draw([{ name: "Done", count: 2, posts: [a, d] }], [a, d]);
    expect(byCls(r, "blyg-toc-progress-text")?.text).toBe("2 of 2 posts read");
    expect(byCls(r, "blyg-toc-continue")).toBeUndefined();
  });
  it("the button opens the first unread post in page order and turns on Unread only", () => {
    const opened: Array<{ p: ReadingPost; walk: DigestWalk }> = [];
    const walk = new DigestWalk();
    expect(walk.skipRead).toBe(false);
    const r = draw(entries, [a, b, c, d], opened, walk);
    byCls(r, "blyg-toc-continue")?.click();
    expect(opened.map((o) => o.p.remoteId)).toEqual(["b"]);
    expect(walk.skipRead).toBe(true);
  });
  it("folding the Contents takes the section list, legend and progress line with it; the read button stays outside the fold", () => {
    const many: TocEntry[] = Array.from({ length: TOC_OPEN_MAX + 1 }, (_, i) => ({ name: `S${i}`, count: 1, posts: [post(`p${i}`, i % 2 === 0)] }));
    const r = draw(many, many.flatMap((e) => e.posts ?? []));
    const details = r.all().find((e) => e.tag === "details") as El;
    const inside = (cls: string): boolean => details.all().some((e) => e.cls.has(cls));
    for (const cls of ["blyg-toc-list", "blyg-toc-legend", "blyg-toc-progress-text"]) expect(inside(cls)).toBe(true);
    expect(inside("blyg-toc-continue")).toBe(false);
    expect(byCls(r, "blyg-toc-continue")).toBeDefined(); // visible whether folded or not
  });
  it("the read button is gone when nothing is unread, folded or not", () => {
    const many: TocEntry[] = Array.from({ length: TOC_OPEN_MAX + 1 }, (_, i) => ({ name: `S${i}`, count: 1, posts: [post(`p${i}`, true)] }));
    expect(byCls(draw(many, many.flatMap((e) => e.posts ?? [])), "blyg-toc-continue")).toBeUndefined();
  });
  it("a short Contents (no fold) keeps the line in the box, as before", () => {
    const r = draw(entries, [a, b, c, d]);
    expect(r.all().some((e) => e.tag === "details")).toBe(false);
    expect(byCls(r, "blyg-toc-progress")).toBeDefined();
  });
});
