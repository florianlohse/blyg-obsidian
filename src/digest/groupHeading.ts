// The heading of a same-author group (layout C). The model's line, when there is one, wins. Without it the heading is made on this device from what it already holds, with no new AI request:
// the topics of the members' own saved lines (a post's line is "<Author> on <topic>"; `topicOf` takes the topic), else the members' keywords, else the author's name. Pure.
import { finishCluster, prepareDocs } from "./cluster";
import { topicOf } from "./singleLine";
import { authorOf, keywordsOf } from "./storyMeta";
import type { ReadingPost } from "../studio/reading";

/** The longest heading, in characters, suffix included. */
export const GROUP_HEADING_MAX = 90;

const more = (n: number): string => ` · and ${n} more`;

/** `text` cut at a word to at most `max` characters including a closing "…"; unchanged when it fits. A single word longer than `max` is cut where it must be. */
function atWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(1, max - 1);
  const cut = text.slice(0, room + 1);
  const space = cut.lastIndexOf(" ");
  const head = (space > 0 && cut.charAt(room) !== " " ? cut.slice(0, space) : cut.slice(0, room)).replace(/[\s,.;:–—-]+$/u, "");
  return `${head === "" ? text.slice(0, room) : head}…`;
}

/** The topics, joined with ", ", as many as fit with the " · and N more" that names the rest; the first topic is cut at a word when it alone does not fit. */
function joinTopics(topics: readonly string[]): string {
  for (let k = topics.length; k >= 1; k--) {
    const heading = topics.slice(0, k).join(", ") + (k < topics.length ? more(topics.length - k) : "");
    if (heading.length <= GROUP_HEADING_MAX) return heading;
  }
  const rest = topics.length > 1 ? more(topics.length - 1) : "";
  return atWord(topics[0] ?? "", GROUP_HEADING_MAX - rest.length) + rest;
}

export function groupHeading(g: { line: string; posts: readonly ReadingPost[] }, lines: Readonly<Record<string, string>>): string {
  if (g.line) return g.line;
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const p of g.posts) {
    const line = lines[p.remoteId];
    const topic = line ? topicOf(line, p) : "";
    if (topic === "" || seen.has(topic.toLowerCase())) continue;
    seen.add(topic.toLowerCase());
    topics.push(topic);
  }
  if (topics.length > 0) return joinTopics(topics);
  const keywords = keywordsOf(finishCluster(prepareDocs(g.posts))?.terms ?? [], g.posts.map(authorOf));
  return keywords.length > 0 ? atWord(keywords.join(", "), GROUP_HEADING_MAX) : authorOf(g.posts[0] as ReadingPost);
}
