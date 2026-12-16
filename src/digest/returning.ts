// #404: an older story that gets a new reply comes back in today's Daily as a small "Update" row in its original section. Only reply links count (the reply's own `stubTarget`:
// the same id as a post of a story in a kept earlier edition); no topic similarity, so the result is predictable. The story's identity is the `sid` its record kept (the id of the
// story's edition record, derived from its oldest post), so the same story is one story across editions; a record without one gets the id from the story's first post.
// A reply to a story older than the kept editions is not found here and stays an ordinary post (with the #245 "In reply to" line). No AI text: the saved headline and summary are reused. Pure.
import type { ReadingPost } from "../studio/reading";
import type { PastEdition } from "./history";
import { storyIdFor } from "./sync/state";

export interface ReturningStory {
  /** The story's identity across editions. */
  sid: string;
  /** The newest kept edition the story was in (its id is the cutoff), and the story's position in it. */
  edition: number;
  index: number;
  headline: string;
  summary: string;
  /** The section the story stood in then (null: the plain front page, or none). */
  section: string | null;
  /** The new replies, in the order given. */
  replies: ReadingPost[];
}

/**
 * The returning stories for `candidates` (posts of today's edition that are not in a story today). `past`: the saved editions, any order; only those before `today` count.
 * `inEdition`: every post id of today's edition (a reply whose parent is in the edition is not an update: the page already groups it).
 */
export function returningStories(candidates: readonly ReadingPost[], past: readonly PastEdition[], today: number, inEdition: ReadonlySet<string>): ReturningStory[] {
  const older = past.filter((e) => e.id < today).sort((a, b) => b.id - a.id); // newest first
  const bySid = new Map<string, ReturningStory>();
  for (const p of candidates) {
    const t = p.stubTarget;
    if (!p.isReply || !t || typeof t.id !== "string" || t.id === "" || inEdition.has(t.id)) continue;
    let found: ReturningStory | null = null;
    for (const e of older) {
      const i = e.stories.findIndex((s) => s.posts.includes(t.id));
      if (i < 0) continue;
      const s = e.stories[i];
      if (!s || s.headline === "") continue; // nothing saved to show: an ordinary post
      const sec = e.sections?.find((x) => x.stories.includes(i));
      found = { sid: s.sid ?? storyIdFor(s.posts[0] ?? t.id), edition: e.id, index: i, headline: s.headline, summary: s.summary, section: sec ? sec.name : null, replies: [] };
      break;
    }
    if (!found) continue;
    const have = bySid.get(found.sid);
    if (have) have.replies.push(p);
    else bySid.set(found.sid, { ...found, replies: [p] });
  }
  return [...bySid.values()];
}
