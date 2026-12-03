// What a single post's line says in the digest: the CONTENT first. The AI line used to read "<Author> on <topic>"; the author is shown on its own line now ("by <Author>"),
// so the stored lines keep working: a leading "<Author> on " that matches the post's author is cut off, any other line is shown as it is. Pure.
import { firstSentence } from "./cluster";
import { isImageOnly, ownWords } from "./quotes";
import { authorOf } from "./storyMeta";
import type { ReadingPost } from "../studio/reading";

const upper = (s: string): string => (s === "" ? s : s.charAt(0).toUpperCase() + s.slice(1));

/** The line without a leading "<Author> on " (the author is the post's, case as it was sent); other lines are returned as they are. */
export function topicOf(line: string, p: ReadingPost): string {
  const t = line.trim();
  for (const name of [authorOf(p), (p.authorName ?? "").trim(), p.subscriptionTitle]) {
    if (name !== "" && t.startsWith(`${name} on `) && t.length > name.length + 4) return upper(t.slice(name.length + 4).trim());
  }
  return t;
}

/** The bold line of a single post: the AI line's topic, else the post's first sentence, else "Image post" for a post that is only pictures; "" when it has none of these. */
export function contentLine(p: ReadingPost, line?: string): string {
  const fromAi = line ? topicOf(line, p) : "";
  if (fromAi !== "") return fromAi;
  const first = firstSentence(ownWords(p));
  return first !== "" ? first : isImageOnly(p) ? IMAGE_POST : "";
}

/** What a post that is only pictures is called where its words would show. */
export const IMAGE_POST = "Image post";

/**
 * A standalone post of an earlier edition, from the record alone (the post may no longer be in the reader): the headline is the saved line without a leading "<Author> on ",
 * the byline "by <Author>" separate; older records without a line show the author, without an author the line, without both "A post". Pure.
 */
export function pastLine(line: string | undefined, who: string | undefined): { head: string; by: string } {
  const name = (who ?? "").trim();
  const t = (line ?? "").trim();
  if (t === "") return { head: name || "A post", by: "" };
  if (name === "") return { head: t, by: "" };
  const topic = t.startsWith(`${name} on `) && t.length > name.length + 4 ? upper(t.slice(name.length + 4).trim()) : t;
  return { head: topic, by: `by ${name}` };
}

/** The standfirst under it. */
export const byLine = (p: ReadingPost): string => `by ${authorOf(p)}`;
