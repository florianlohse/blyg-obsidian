// #414: a reply post says what it answers. A quiet line above the body, "In response to <author>", for a post whose item names a target (`stubTarget`). When the reader holds the
// target it opens it; otherwise the line names the blyg and opens its address on the web. A post without a target gets no line. Drawing only.
import { sameOrigin } from "../studio/record";
import type { ReadingPost } from "../studio/reading";
import { hostOf } from "./readerMentions";

/** The post a reply answers, when the list holds it. */
export const targetOf = (p: ReadingPost, posts: ReadingPost[]): ReadingPost | null => {
  const t = p.stubTarget;
  if (!p.isReply || !t) return null;
  return posts.find((q) => q.remoteId === t.id && !!q.origin && sameOrigin(t.origin, q.origin)) ?? null;
};

/** The line's words: the author of the target when it is held, else the blyg's host. */
export function inResponseText(p: ReadingPost, posts: ReadingPost[]): string | null {
  if (!p.isReply || !p.stubTarget) return null;
  const held = targetOf(p, posts);
  const who = held ? held.authorName ?? held.subscriptionTitle : hostOf(p.stubTarget.origin) ?? p.stubTarget.origin;
  return `In response to ${who}`;
}

export function drawInResponseTo(into: HTMLElement, p: ReadingPost, posts: ReadingPost[], open: (q: ReadingPost) => void, web: (url: string) => void): void {
  const text = inResponseText(p, posts);
  if (text === null || !p.stubTarget) return;
  const held = targetOf(p, posts);
  const origin = p.stubTarget.origin;
  const line = into.createEl("button", { cls: "blyg-reader-inresponse blyg-reader-quiet", text, attr: { title: held ? "Open the post this answers" : "Open the blyg this answers" } });
  line.addEventListener("click", () => (held ? open(held) : web(origin)));
}
