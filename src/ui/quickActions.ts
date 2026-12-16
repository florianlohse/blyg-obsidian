// The quick-action menu's logic without any drawing (DG13): the long-press detector (injected clock) and which entries a menu holds for each context.
// Pure: nothing here imports Obsidian, asks the Studio or writes anything. The menu itself is drawn in quickMenu.ts; every entry is one explicit tap.
import { isUnread, type ReadingPost } from "../studio/reading";
import { markable, unmarkable } from "../digest/markQueue";
import { isUnfollowedPost, unfollowedReplyTitle } from "./readerFollow";
import { SHELF_MAX } from "../studio/shelf";
import { hopperable } from "../app/postHoppers";
import { linkable } from "../app/readerLink";
import { hasVersions } from "../app/postVersions";
import { contactable } from "../app/contactBook";

/** How long a finger must stay down, and how far it may drift (in pixels) before the press is a scroll, not a press. */
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP = 10;

export interface Timers {
  set(fn: () => void, ms: number): number;
  clear(handle: number): void;
}

/** One finger held still for LONG_PRESS_MS fires once; movement, a second finger, a scroll or letting go earlier cancels it. `end()` says whether the press fired, so the click that follows can be swallowed. */
export class LongPress {
  private handle: number | null = null;
  private fired = false;
  private x = 0;
  private y = 0;
  constructor(private readonly timers: Timers, private readonly onPress: (x: number, y: number) => void, private readonly ms = LONG_PRESS_MS, private readonly slop = LONG_PRESS_SLOP) {}

  start(touches: number, x: number, y: number): void {
    this.cancel();
    this.fired = false;
    if (touches !== 1) return;
    this.x = x;
    this.y = y;
    this.handle = this.timers.set(() => {
      this.handle = null;
      this.fired = true;
      this.onPress(this.x, this.y);
    }, this.ms);
  }
  move(touches: number, x: number, y: number): void {
    if (this.handle === null) return;
    if (touches !== 1 || Math.hypot(x - this.x, y - this.y) > this.slop) this.cancel();
  }
  /** The container scrolled: never a press. */
  scroll(): void {
    this.cancel();
  }
  cancel(): void {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }
  /** The finger lifted. True when the press had fired: the caller must not let the release open the post. */
  end(): boolean {
    this.cancel();
    const was = this.fired;
    this.fired = false;
    return was;
  }
}

export type QuickId = "open" | "reply" | "read" | "unread" | "save" | "unsave" | "hopper" | "link" | "versions" | "related" | "hideSource" | "contact";
export interface QuickEntry {
  id: QuickId;
  title: string;
  /** An Obsidian icon name. */
  icon: string;
  disabled?: boolean;
  /** The hover text (the same words as the open post's button). */
  tooltip?: string;
}

export interface PostOpts {
  /** The Studio has fetched this post (false: it cannot be replied to or marked read yet). Default true. */
  fetched?: boolean;
  /** This surface can mark (the host has the write path). Default true. */
  canMark?: boolean;
  /** This surface can reply. Default true. */
  canReply?: boolean;
  /** The shelf (SH1): where the host has one, the menu holds "Save for later" (or "Remove from saved" for a post that is on it). Absent: no such entry. */
  shelf?: { saved: boolean; full: boolean };
  /** #264: this surface can put the post in a hopper: the menu holds "Add to hopper…" for a post of a blyg you read. */
  hopper?: boolean;
  /** #270: this surface can start a new post that links to the post: the menu holds "Link in a new post". */
  link?: boolean;
  /** #266: this surface can show the versions of the post: the menu holds "Versions…" for a post that has an earlier one. */
  versions?: boolean;
  /** #250: this surface can list related notes of the vault. */
  related?: boolean;
  /** #195: this surface can hide a source for the edition (the Daily). The title names the source. */
  hideSource?: string;
  /** #275: this surface can add the author to the address book: the menu holds "Add author to address book…" for someone else's post of a blyg with an address. */
  contact?: boolean;
}

/** The menu of one post (a feed card, a post row of the digest). Reply follows the open post's own Reply button: disabled for a withdrawn or own post, plain (no quote) for a blyg you do not follow. */
export function postEntries(p: ReadingPost, o: PostOpts = {}): QuickEntry[] {
  const fetched = o.fetched !== false;
  const out: QuickEntry[] = [{ id: "open", title: "Open", icon: "book-open" }];
  const held = p.subscriptionId !== "" && fetched;
  if (o.canReply !== false) {
    const tooltip = p.own === true ? "Your own post: write the follow-up in your vault" : isUnfollowedPost(p) ? unfollowedReplyTitle : held ? "Reply in Obsidian: a new thread that answers this post" : fetched ? "Subscribe to this blyg in your Studio to reply to its posts from here." : "Your Studio has not fetched this post yet.";
    out.push({ id: "reply", title: "Reply", icon: "reply", tooltip, ...(p.withdrawn || !(held || isUnfollowedPost(p)) ? { disabled: true } : {}) });
  }
  if (o.canMark !== false && p.subscriptionId !== "" && !p.withdrawn && p.own !== true && fetched) {
    out.push(isUnread(p) ? { id: "read", title: "Mark read", icon: "circle-check" } : { id: "unread", title: "Mark unread", icon: "circle" });
  }
  const shelved = p.own === true || (p.subscriptionId !== "" && fetched); // a post no subscription holds cannot be on the shelf
  if (o.shelf && shelved && (o.shelf.saved || !p.withdrawn)) {
    if (o.shelf.saved) out.push({ id: "unsave", title: "Remove from saved", icon: "bookmark-minus" });
    else out.push({ id: "save", title: "Save for later", icon: "bookmark", ...(o.shelf.full ? { disabled: true, tooltip: `Your shelf is full (${SHELF_MAX} posts). Remove one from Saved first.` } : {}) });
  }
  if (o.hopper === true && hopperable(p, fetched)) out.push({ id: "hopper", title: "Add to hopper…", icon: "folder-plus" });
  if (o.link === true && linkable(p) && fetched) out.push({ id: "link", title: "Link in a new post", icon: "link" });
  if (o.versions === true && hasVersions(p) && fetched) out.push({ id: "versions", title: "Versions…", icon: "history" });
  if (o.related === true && !p.withdrawn && fetched) out.push({ id: "related", title: "Related notes…", icon: "files" });
  if (o.hideSource !== undefined && o.hideSource !== "") out.push({ id: "hideSource", title: `Hide posts from ${o.hideSource} today`, icon: "eye-off", tooltip: "Hide this source on this page only; nothing is unfollowed. Undo it under Sources in the menu, or with Show all" });
  if (o.contact === true && contactable(p) && fetched) out.push({ id: "contact", title: "Add author to address book…", icon: "user-plus" });
  return out;
}

/** The menu of a story card: open its first post, mark the whole story read (or, when every post is read, unread again). */
export function storyEntries(posts: readonly ReadingPost[], o: { canMark?: boolean; noun?: string } = {}): QuickEntry[] {
  const out: QuickEntry[] = posts.length > 0 ? [{ id: "open", title: "Open first post", icon: "book-open" }] : [];
  if (o.canMark !== false) {
    if (markable(posts).length > 0) out.push({ id: "read", title: `Mark ${o.noun ?? "story"} read`, icon: "circle-check" });
    else if (unmarkable(posts).length > 0) out.push({ id: "unread", title: `Mark ${o.noun ?? "story"} unread`, icon: "circle" });
  }
  return out;
}
