// The one read indicator of an item of the Daily (#188): a small ring that is empty while nothing of the item is read, half full while some of it is, and full with a check once all of it is.
// The shape says the state (not the colour alone), and the same glyph stands on a story, a group and a single post, in the same place at the right. It is drawn once and updated in place
// (`painters` run whenever a mark changes), so there is never a second mark for the same item. Size and weight are CSS variables (--blyg-readmark-*). Text only: no HTML from a post.
import { isUnread, type ReadingPost } from "../studio/reading";

export type ReadState = "unread" | "partial" | "read";

export function readState(posts: readonly ReadingPost[]): ReadState {
  const read = posts.filter((p) => !isUnread(p)).length;
  return read === 0 ? "unread" : read === posts.length ? "read" : "partial";
}

/** What a screen reader says of the mark: the state in words, and for a partly read bundle how many of its posts are read. */
export function readLabel(posts: readonly ReadingPost[], noun: string): string {
  const state = readState(posts);
  if (state === "read") return `Read ${noun}`;
  if (state === "unread") return `Unread ${noun}`;
  return `Partly read ${noun}: ${posts.filter((p) => !isUnread(p)).length} of ${posts.length} posts read`;
}

function paintGlyph(el: HTMLElement, posts: readonly ReadingPost[]): void {
  const state = readState(posts);
  el.setAttr("data-state", state);
  el.toggleClass("is-read", state === "read");
  el.toggleClass("is-partial", state === "partial");
}

/** The status mark of a story or group (not a button: the long-press menu and "Mark story read" are its actions), as the last child of `card`, placed by the style sheet at the right of the headline. */
export function drawStatusMark(card: HTMLElement, posts: readonly ReadingPost[], noun: string, painters: Array<() => void>): void {
  const mark = card.createSpan({ cls: "blyg-readmark", attr: { role: "img" } });
  const paint = (): void => {
    paintGlyph(mark, posts);
    mark.setAttr("aria-label", readLabel(posts, noun));
  };
  paint();
  painters.push(paint);
}

/** The glyph inside a post's own toggle button: decorative for a screen reader (the button names itself), drawn for the state of `posts` now. */
export function drawGlyph(parent: HTMLElement, posts: readonly ReadingPost[]): void {
  paintGlyph(parent.createSpan({ cls: "blyg-readmark", attr: { "aria-hidden": "true" } }), posts);
}

/** A post's mark when it cannot be toggled (no marking on this host, or nothing markable): the same glyph as a status. */
export function drawPostStatus(parent: HTMLElement, posts: readonly ReadingPost[]): void {
  const mark = parent.createSpan({ cls: "blyg-readmark", attr: { role: "img", "aria-label": readLabel(posts, "post") } });
  paintGlyph(mark, posts);
}
