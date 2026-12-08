// Stable post header: the open post's header has every row that is filled in later from the first paint, and the late answers fill those same elements (src/ui/readerHeaderSlots.ts, styles.css).
// Elements that arrive after the first paint of an open post: the saved mark (the shelf is read after the reader starts), the reading time / "when" / replies chip (the responses are looked up),
// the Studio's "has not fetched this post" note (an isImported answer), the follow note, the status line ("Saved for later.", "Asking your Studio…"), the counter and Skip read (the walk's list).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawHeaderSlots, fetchPending } from "../src/ui/readerHeaderSlots";

class El {
  children: El[] = [];
  classes = new Set<string>();
  text = "";
  constructor(public tag = "div", o?: { cls?: string; text?: string }) {
    (o?.cls ?? "").split(" ").filter(Boolean).forEach((c) => this.classes.add(c));
    this.text = o?.text ?? "";
  }
  createDiv(o?: { cls?: string; text?: string }) { return this.add(new El("div", o)); }
  createSpan(o?: { cls?: string; text?: string }) { return this.add(new El("span", o)); }
  createEl(tag: string, o?: { cls?: string; text?: string }) { return this.add(new El(tag, o)); }
  addClass(c: string) { this.classes.add(c); }
  private add(e: El) { this.children.push(e); return e; }
}
const header = (): El => new El();
const draw = (h: El, o: { reserveFetch?: boolean; status?: string } = {}) => drawHeaderSlots(h as unknown as HTMLElement, { reserveFetch: o.reserveFetch ?? false, status: o.status ?? "" }) as unknown as Record<string, El>;

describe("the open post's header slots", () => {
  it("exist on the first render, before any asynchronous answer, in their final order", () => {
    const h = header();
    const s = draw(h);
    expect(h.children.map((c) => [...c.classes][0])).toEqual(["blyg-reader-bar", "blyg-reader-meta", "blyg-reader-bar", "blyg-reader-replyhint", "blyg-reader-fetchslot", "blyg-reader-followslot", "blyg-reader-status"]);
    expect(s.meta?.children.map((c) => [...c.classes][0])).toEqual(["blyg-reader-postblyg", "blyg-reader-postsep", "blyg-reader-postrest"]);
    expect(s.thumb?.classes.has("blyg-reader-bar-thumb")).toBe(true);
    expect(s.top?.classes.has("blyg-reader-bar-main")).toBe(true);
    // nothing is in them yet
    for (const k of ["name", "rest", "hint", "fetch", "follow"]) expect(s[k]?.children).toHaveLength(0);
  });

  it("later answers fill the same elements: the small print, the fetch note, the follow note and the status line are not replaced", () => {
    const h = header();
    const s = draw(h, { reserveFetch: true });
    const before = [s.name, s.rest, s.fetch, s.follow, s.status].map((e) => e as El);
    const kids = [...h.children];
    // what arrives later: the saved mark, reading time and replies chip in `rest`; the note in `fetch`; a line in `follow`; a message in `status`
    s.rest?.createSpan({ text: "saved" });
    s.rest?.createEl("strong", { text: "3 min read" });
    s.rest?.createEl("a", { cls: "blyg-reader-resp", text: "2 replies" });
    s.fetch?.addClass("blyg-reader-fetchnote");
    s.fetch?.createSpan({ text: "Your Studio has not fetched this post yet." });
    s.follow?.createDiv({ cls: "blyg-reader-follownote" });
    s.status!.text = "Saved for later.";
    expect(h.children).toEqual(kids);
    expect([s.name, s.rest, s.fetch, s.follow, s.status].every((e, i) => e === before[i])).toBe(true);
    expect(h.children.indexOf(s.fetch as El)).toBe(4);
    expect(s.fetch?.classes.has("is-reserved")).toBe(true); // the room was there before the note came
  });

  it("carries the status the reader already has into the status slot", () => {
    expect(draw(header(), { status: "Updated just now" }).status?.text).toBe("Updated just now");
  });

  it("reserves the Studio's note only for a post that can still get it (a blyg the Studio reads, not withdrawn, not from the feed)", () => {
    expect(draw(header(), { reserveFetch: false }).fetch?.classes.has("is-reserved")).toBe(false);
    expect(fetchPending({ subscriptionId: "s", withdrawn: false, inFeed: false })).toBe(true); // opened from the Daily or a mention
    expect(fetchPending({ subscriptionId: "s", withdrawn: false, inFeed: true })).toBe(false); // cold open from the feed
    expect(fetchPending({ subscriptionId: "", withdrawn: false, inFeed: false })).toBe(false); // unfollowed blyg: it has its own follow line
    expect(fetchPending({ subscriptionId: "s", withdrawn: true, inFeed: false })).toBe(false);
  });
});

describe("the header's rows keep their room in the style sheet (no fixed pixel height)", () => {
  const css = readFileSync("styles.css", "utf8");
  const block = css.slice(css.indexOf("/* Stable post header"));
  it("keeps the small print's lines, the thumb row, the status line and the Studio's note as rows from first paint", () => {
    expect(block).toMatch(/\.blyg-reader-postmeta > \.blyg-reader-postblyg, \.blyg-reader-postmeta > \.blyg-reader-postrest \{ height: 1\.35em; \}/);
    expect(block).toMatch(/\.blyg-reader-header \.blyg-reader-bar-thumb \{ min-height: var\(--blyg-btn-h\); \}/);
    expect(block).toMatch(/\.blyg-reader-header > \.blyg-reader-status \{ display: block; min-height: 1\.4em; \}/);
    expect(block).toMatch(/\.blyg-reader-fetchslot\.is-reserved \{[^}]*min-height: calc\(3 \* 1\.4em/);
  });
  it("hides a quiet status line without removing its row", () => {
    expect(css).toMatch(/\.blyg-reader-status\.is-quiet \{ visibility: hidden; \}/);
    expect(css).not.toMatch(/\.blyg-reader-status\.is-quiet \{ display: none; \}/);
  });
  it("uses no pixel heights in the new block", () => {
    expect(block).not.toMatch(/(?<!min-)height: \d+px/);
    expect(block).not.toMatch(/min-height: \d+px/);
  });
});
