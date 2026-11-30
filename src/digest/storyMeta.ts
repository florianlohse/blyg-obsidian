// The small lines under a story: who wrote it and, for a story without an AI summary, a few keywords. Pure.
import type { ReadingPost } from "../studio/reading";

export const KEYWORDS_MAX = 3;
export const AUTHORS_SHOWN = 3;

/** The name the reader shows for a post: its author, else the blyg's title. */
export const authorOf = (p: ReadingPost): string => (p.authorName ?? "").trim() || p.subscriptionTitle;

/**
 * Who wrote a post, as identity rather than as a name: the blyg it comes from, the author's name and the author's own page. Two people can share a display name, so a
 * name alone never decides that two posts have one author. A post that names no author is by the blyg itself: the page already shows the blyg's title as its author, and a blyg
 * whose posts carry no author name (a one-person blyg that never set one) must still group. null only when the post says neither who wrote it nor which blyg it came from.
 */
export const authorKey = (p: ReadingPost): string | null => {
  const blyg = p.origin || p.subscriptionId;
  return blyg ? [blyg, (p.authorName ?? "").trim().toLowerCase(), p.authorUrl ?? ""].join("|") : null;
};
/** A term worth showing: not a number, not an address, not a lone character. */
const isKeyword = (t: string): boolean => t.length >= 3 && !/\d/.test(t) && !/^(https?|www)\b|[./:@]/i.test(t);

/** At most KEYWORDS_MAX terms, without numbers, address-like tokens, or words that are part of an author's name. */
export function keywordsOf(terms: readonly string[], authors: readonly string[]): string[] {
  const nameWords = new Set(authors.flatMap((a) => a.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(Boolean));
  return terms.filter((t) => isKeyword(t) && !nameWords.has(t.toLowerCase())).slice(0, KEYWORDS_MAX);
}

/** "by Ann, Bo" — each name once, in order; more than AUTHORS_SHOWN end in "and N more". "" when nobody is named. */
export function authorsLine(posts: readonly ReadingPost[]): string {
  const names = [...new Set(posts.map(authorOf).filter(Boolean))];
  if (names.length === 0) return "";
  const shown = names.slice(0, AUTHORS_SHOWN).join(", ");
  return `by ${shown}${names.length > AUTHORS_SHOWN ? ` and ${names.length - AUTHORS_SHOWN} more` : ""}`;
}
