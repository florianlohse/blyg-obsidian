// #270: "Link in a new post": from a post you are reading, start a new fragment whose first line is a native link to that post (`[[id | label]]`, the form "Insert link to item"
// writes). The note is a draft in the vault: it can be edited or deleted like any other, and nothing is sent. Every dependency is injected (tests/app/readerLink.test.ts).
import type { ReadingPost } from "../studio/reading";
import { cleanLabel } from "../studio/text";

export interface ReaderLinkHost {
  /** Start a new post from the open or listed post; resolves when the note is made. */
  linkPost(post: ReadingPost): Promise<void>;
}

/** The post can be linked: it is a post of a blyg you read (the Studio holds it), not your own, and not withdrawn. */
export const linkable = (p: Pick<ReadingPost, "subscriptionId" | "withdrawn" | "own">): boolean => p.subscriptionId !== "" && !p.withdrawn && p.own !== true;

/** The link as the note's first line, then room to write: the label is the blyg's name and the post's opening words. */
export function linkBody(post: Pick<ReadingPost, "remoteId" | "subscriptionTitle">, excerpt: string): string {
  const label = cleanLabel(post.subscriptionTitle !== "" && excerpt !== "" ? `${post.subscriptionTitle}: ${excerpt}` : post.subscriptionTitle || excerpt);
  return `[[${post.remoteId}${label === "" ? "" : ` | ${label}`}]]\n\n`;
}

export function createReaderLink(deps: { excerpt: (post: ReadingPost) => string; createFragment: (body: string) => Promise<void>; notify: (text: string, ms: number) => void }): ReaderLinkHost["linkPost"] {
  return async (post) => {
    if (!linkable(post)) return void deps.notify("This post cannot be linked from here: it is yours, withdrawn, or not held by your Studio.", 8000);
    await deps.createFragment(linkBody(post, deps.excerpt(post)));
  };
}
