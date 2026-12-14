import { plainText } from "./defang";
import { ownWords } from "../digest/quotes";
import type { ReadingPost } from "../studio/reading";

/** The first words of a post, as plain text. Read from the string, never from an element: a list of posts must not request a single image. */
export function excerptOf(html: string, max = 140): string {
  const text = plainText(html);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** #213: a reply's excerpt is its own words, not the parent it quotes (the quote comes first in a reply and used to fill the card). A quote-only reply keeps its quote. */
export function replyExcerptOf(post: ReadingPost, max = 200): string {
  const text = ownWords(post);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The same for one of your own replies, from its Markdown: the lines that quote ("> …", a quote directive) are left out unless nothing else is left. */
export function ownReplyExcerptOf(md: string, max = 200): string {
  const lines = md.split("\n");
  const own = lines.filter((l) => !/^\s*>/.test(l) && !/^\s*!?\[\[[^\]]*\]\]\s*$/.test(l));
  const pick = own.join(" ").trim() !== "" ? own : lines;
  return excerptOf(`<p>${pick.join(" ").replace(/[<>&]/g, " ")}</p>`, max);
}
