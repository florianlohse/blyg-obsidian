// The order of the digest page, in one place. The rule (also said in the page's "How this is grouped" note):
//   - Top stories lead and the plain Top stories: the biggest stories first (most posts), then the one with the newest post, then by the lowest post id in it.
//   - Within a section, in this order: the stories (by the time of their NEWEST post, newest first), then the same-author groups (by their newest member, newest first), then the other single
//     posts (newest first).
//   - Read posts sink: inside a section a story or post you have already read comes after the unread ones (the relative order is kept otherwise).
//   - Window: a post belongs to an edition by `postTime` (when the Studio first saw it), not by its published date, so a post imported late can show an older date.
//   - Sections: the section holding the newest item first; "Other" always last.
// "Newest" is a post's own time (`postTime`: when the Studio first saw it, else its date). Sorting is on numbers, never on text, except as the last tie-break.
// Pure; the record's own order (the order stories were made in) is never the page's order.
import type { ReadingPost } from "../studio/reading";
import { postTime, type Cluster } from "./cluster";
import { isUnread } from "../studio/reading";
import { MIN_GROUP, OTHER_NAME, type Section } from "./sections";

const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The last tie-break between stories: the lowest post id in it (a story id is a hash of its oldest post, so it says nothing about order; the post ids are the same on every device). */
const firstPostId = (c: Cluster): string => c.posts.reduce((m, p) => (p.remoteId < m ? p.remoteId : m), c.posts[0]?.remoteId ?? c.id ?? c.headline);
const tie = (a: Cluster, b: Cluster): number => text(firstPostId(a), firstPostId(b)) || text(a.id ?? a.headline, b.id ?? b.headline);
/** Biggest story first, then the newest post, then the lowest post id. */
export const bySize = (a: Cluster, b: Cluster): number => b.posts.length - a.posts.length || b.newest - a.newest || tie(a, b);
/** Newest post first (a story by its newest post). */
export const byNewestStory = (a: Cluster, b: Cluster): number => b.newest - a.newest || tie(a, b);
export const byNewestPost = (a: ReadingPost, b: ReadingPost): number => postTime(b) - postTime(a) || text(a.remoteId, b.remoteId);

/** A section as it is drawn: the stories (positions in `front`) and single posts it holds, in page order. */
export interface Drawn {
  name: string;
  about?: string;
  stories: number[];
  singles: ReadingPost[];
  /** Same-author groups among `singles` (each with MIN_GROUP members or more that are all drawn), in page order: after the stories and before the other single posts; unread first, then by the newest member. */
  groups: Array<{ id: string; line: string; posts: ReadingPost[] }>;
  /** The newest time of anything in it. */
  newest: number;
}

/** The sections in page order, each with its stories and single posts in page order. `skip`: story positions drawn elsewhere (the lead block). Empty sections are left out. */
export function drawnSections(sections: readonly Section[], front: readonly Cluster[], singles: ReadonlyMap<string, ReadingPost>, skip: (i: number) => boolean = () => false): Drawn[] {
  const out: Drawn[] = [];
  for (const s of sections) {
    const unreadStory = (i: number): number => ((front[i] as Cluster).posts.some(isUnread) ? 0 : 1);
    const stories = s.ids.filter((i) => !skip(i) && front[i] !== undefined).sort((a, b) => unreadStory(a) - unreadStory(b) || byNewestStory(front[a] as Cluster, front[b] as Cluster));
    const posts = (s.posts ?? []).flatMap((id) => singles.get(id) ?? []).sort((a, b) => Number(!isUnread(a)) - Number(!isUnread(b)) || byNewestPost(a, b));
    if (stories.length + posts.length === 0) continue;
    const newest = Math.max(...stories.map((i) => (front[i] as Cluster).newest), ...posts.map(postTime));
    // A group counts only while enough of its members are on the page (a withdrawn or missing post can dissolve it); every post is in at most one group.
    const taken = new Set<string>();
    const groups = (s.groups ?? []).flatMap((g) => {
      const members = posts.filter((p) => g.posts.includes(p.remoteId) && !taken.has(p.remoteId));
      if (members.length < MIN_GROUP) return [];
      members.forEach((p) => taken.add(p.remoteId));
      return [{ id: g.id, line: g.line, posts: members }];
    });
    const unreadGroup = (g: { posts: ReadingPost[] }): number => (g.posts.some(isUnread) ? 0 : 1);
    const newestOf = (g: { posts: ReadingPost[] }): number => Math.max(...g.posts.map(postTime));
    groups.sort((a, b) => unreadGroup(a) - unreadGroup(b) || newestOf(b) - newestOf(a) || text(a.id, b.id));
    out.push({ name: s.name, ...(s.about ? { about: s.about } : {}), stories, singles: posts, groups, newest });
  }
  return out.sort((a, b) => Number(a.name === OTHER_NAME) - Number(b.name === OTHER_NAME) || b.newest - a.newest || text(a.name, b.name));
}
