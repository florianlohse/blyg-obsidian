// #364: the Daily's two ways to decide what is a Story. "v1" is today's rule: replies, shared quotes and strong similarity join posts, and two joined posts are a Story.
// "v2" is the experimental rule (the issue's candidate rules, chosen on the Digest menu, synced between devices): a Story must be EARNED by explicit links, and similarity
// alone never makes one. It is a way of LOOKING at the same edition: it reads the clusters the edition already holds and only decides which stay Stories and which become single
// posts (the Mixed bag, as before). It never writes: the edition's record, its synced membership, its saved texts and the read marks are untouched, so switching back to v1 gives
// exactly the existing edition. Pure and deterministic.
import type { ReadingPost } from "../studio/reading";
import { postTime, type Cluster } from "./cluster";
import { quotedIdsOf } from "./quotes";
import type { PastEdition } from "./history";

export type StoryRules = "v1" | "v2";

/** What a v2 Story is made of, for the report. */
export interface EarnedStory {
  posts: ReadingPost[];
  authors: number;
  /** Why it qualifies, in words for the report. */
  why: "conversation" | "shared target" | "own chain";
}

const authorOf = (p: ReadingPost): string => p.subscriptionId;

/** The items a post answers or quotes (never its own id). */
const targetsOf = (p: ReadingPost): string[] => [...new Set([...(p.stubTarget ? [p.stubTarget.id] : []), ...quotedIdsOf(p)])].filter((id) => id !== p.remoteId);

/** Groups of posts joined by an explicit link only: one touches the item another is, or both touch the same item. */
export function explicitGroups(posts: readonly ReadingPost[]): ReadingPost[][] {
  const parent = posts.map((_, i) => i);
  const find = (i: number): number => ((parent[i] as number) === i ? i : (parent[i] = find(parent[i] as number)));
  const union = (a: number, b: number): void => void (parent[Math.max(find(a), find(b))] = Math.min(find(a), find(b)));
  const owner = new Map<string, number>();
  const touched = new Map<string, number>();
  posts.forEach((p, i) => {
    owner.set(p.remoteId, i);
    for (const t of targetsOf(p)) {
      const first = touched.get(t);
      if (first === undefined) touched.set(t, i);
      else union(i, first);
    }
  });
  posts.forEach((p, i) => {
    for (const t of targetsOf(p)) {
      const o = owner.get(t);
      if (o !== undefined) union(i, o);
    }
  });
  const groups = new Map<number, ReadingPost[]>();
  posts.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]));
  return [...groups.values()];
}

/** Whether one explicitly linked group earns Story status, and why. */
export function earned(group: readonly ReadingPost[]): EarnedStory["why"] | null {
  const authors = new Set(group.map(authorOf));
  // Responses or quotations from at least two distinct authors to one shared target (the target may be outside the edition).
  const byTarget = new Map<string, Set<string>>();
  for (const p of group) for (const t of targetsOf(p)) byTarget.set(t, (byTarget.get(t) ?? new Set()).add(authorOf(p)));
  if (group.length >= 3 && authors.size >= 2) return "conversation";
  if ([...byTarget.values()].some((a) => a.size >= 2)) return "shared target";
  // One author: an explicit chain of at least three posts, each linked to another of the chain (answering it or quoting it). Quoting a common outside target does not make a chain.
  if (authors.size === 1 && group.length >= 3) {
    const ids = new Set(group.map((p) => p.remoteId));
    const inner = group.filter((p) => targetsOf(p).some((t) => ids.has(t))).length;
    if (inner >= group.length - 1) return "own chain";
  }
  return null;
}

const rank = (a: EarnedStory, b: EarnedStory): number => b.authors - a.authors || b.posts.length - a.posts.length || Math.max(...b.posts.map(postTime)) - Math.max(...a.posts.map(postTime));

/**
 * The edition seen under v2: the Stories earned, ranked by distinct authors, then connected posts, then recency, and every other post as a single one. Every post is accounted for.
 * A cluster that v1 formed and that v2 keeps whole keeps its id and its saved text; one that v2 splits or drops loses them (its parts are new groups).
 */
export function applyStoryRules(rules: StoryRules, clusters: readonly Cluster[], mixed: readonly ReadingPost[]): { clusters: Cluster[]; mixed: ReadingPost[] } {
  if (rules === "v1") return { clusters: [...clusters], mixed: [...mixed] };
  const kept: Array<{ story: EarnedStory; cluster: Cluster }> = [];
  const single: ReadingPost[] = [...mixed];
  for (const c of clusters) {
    for (const g of explicitGroups(c.posts)) {
      const why = earned(g);
      if (why === null) {
        single.push(...g);
        continue;
      }
      const whole = g.length === c.posts.length;
      const posts = c.posts.filter((p) => g.includes(p)); // the cluster's own order (lead first)
      kept.push({ story: { posts, authors: new Set(g.map(authorOf)).size, why }, cluster: whole ? c : { posts, newest: Math.max(...posts.map(postTime)), headline: c.headline, terms: c.terms } });
    }
  }
  kept.sort((a, b) => rank(a.story, b.story));
  return { clusters: kept.map((k) => k.cluster), mixed: single };
}

/**
 * A past edition's record seen under the rules: with v1 the record as written. With v2 a saved Story stays only when the posts the reader still holds earn it (a post it no longer holds
 * cannot be judged and does not count against it); every other Story's posts become single posts (rows, as for any post that is not in a Story), listed under the section that held the Story.
 * Nothing is written: the record itself is untouched, so v1 gives the edition exactly as written. Pure.
 */
export function projectPast(rules: StoryRules, rec: PastEdition, byId: ReadonlyMap<string, ReadingPost>): PastEdition {
  if (rules === "v1") return rec;
  const keep = rec.stories.map((s) => {
    const held = s.posts.map((id) => byId.get(id)).filter((p): p is ReadingPost => p !== undefined);
    const groups = explicitGroups(held);
    return groups.length === 1 && earned(groups[0] ?? []) !== null;
  });
  if (keep.every(Boolean)) return rec;
  const at = new Map<number, number>();
  const stories = rec.stories.filter((_, i) => keep[i] && at.set(i, at.size));
  const demoted = (i: number): string[] => (keep[i] ? [] : (rec.stories[i]?.posts ?? []));
  const singles = [...new Set([...rec.singles, ...rec.stories.flatMap((_, i) => demoted(i))])];
  const sections = rec.sections
    ? rec.sections.map((sec) => ({ ...sec, stories: sec.stories.filter((i) => keep[i]).map((i) => at.get(i) as number), posts: [...new Set([...sec.posts, ...sec.stories.flatMap(demoted)])] }))
    : null;
  return { ...rec, stories, singles, sections };
}
