// #503: the words and marks of the reader's reply controls follow the selection in one place. While a passage of the open post is selected the header's
// Reply gets a quote icon (its words stay "Reply": the room is short), the foot's large button says "Reply with quote" and the grey link says "Send quote".
import type { ReadingPost } from "../studio/reading";
import { PM } from "../app/passageMessages";
import { isUnfollowedPost, unfollowedReplyTitle } from "./readerFollow";

/** Why Reply is unavailable for the post (a sentence), or null when it works. `fetched`: the Studio has fetched it. */
export function replyOffReason(p: ReadingPost, fetched: boolean): string | null {
  if (p.withdrawn) return "This post was withdrawn: it cannot be replied to.";
  if (isUnfollowedPost(p)) return null;
  if (p.subscriptionId !== "" && fetched) return null;
  return fetched ? "Subscribe to this blyg in your Studio to reply to its posts from here." : "Your Studio has not fetched this post yet.";
}

/** The tooltip of a working Reply; `quote`: a passage is selected. */
export function replyTitleOf(p: ReadingPost, quote: boolean): string {
  if (p.own === true) return "Your own post: write the follow-up in your vault";
  if (isUnfollowedPost(p)) return unfollowedReplyTitle;
  return quote ? "Reply in Obsidian: a new thread that quotes exactly the passage you selected" : "Reply in Obsidian: a new thread that answers this post";
}

/** `quote`: a passage is selected and the reply would quote it; `send`: a passage is selected (the link sends it, followed or not). */
export function syncReplyUi(root: HTMLElement, o: { quote: boolean; send: boolean; addIcon: (el: HTMLElement, icon: string) => void }): void {
  const reply = root.querySelector<HTMLElement>(".blyg-reader-header .blyg-reader-replybtn");
  if (reply) {
    reply.toggleClass("is-quote", o.quote);
    reply.setAttr("aria-label", o.quote ? "Reply with quote" : "Reply");
    const icon = reply.querySelector(".blyg-reply-quote-icon");
    if (o.quote && !icon) { o.addIcon(reply, "quote"); reply.firstElementChild?.addClass("blyg-reply-quote-icon"); }
    else if (!o.quote) icon?.remove();
  }
  root.querySelector(".blyg-reader-header .blyg-reader-sendnote")?.setText(o.send ? PM.dockSendQuote : PM.dockSend);
}
