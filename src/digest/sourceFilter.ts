// #195: the Daily's source filter. A source is a followed blyg (its subscription, else its origin). Hiding a source is a view of the page: nothing is unfollowed, nothing is written,
// the AI is not asked again, and the digest's own record is untouched; it lasts for one edition and is gone when the edition changes (an exclusion from the digest itself is a setting, not this).
// A story is hidden only when all of its posts are from hidden sources; one with other sources stays whole (its saved text was written from all of them) and says how many are hidden. Pure.
import type { ReadingPost } from "../studio/reading";
import type { Cluster } from "./cluster";
import type { DailyModel } from "./daily";

export const sourceKey = (p: ReadingPost): string => p.subscriptionId || p.origin || "";
const nameOf = (p: ReadingPost): string => p.subscriptionTitle || p.origin || "Unknown source";

export interface SourceCount {
  key: string;
  name: string;
  /** Posts of this source in the edition as drawn without a filter (stories, the posts beyond the front page that are drawn, and single posts). */
  count: number;
}

const drawnPosts = (m: DailyModel): ReadingPost[] => [...m.front, ...m.kept, ...m.rest].flatMap((c) => c.posts).concat(m.mixed);

/** The sources of the edition with their post counts, most posts first, then by name. */
export function sourcesOf(m: DailyModel): SourceCount[] {
  const by = new Map<string, SourceCount>();
  for (const p of drawnPosts(m)) {
    const key = sourceKey(p);
    if (key === "") continue;
    const have = by.get(key);
    if (have) have.count++;
    else by.set(key, { key, name: nameOf(p), count: 1 });
  }
  return [...by.values()].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export interface Filtered {
  model: DailyModel;
  /** Posts taken off the page (single posts, and every post of a story that went), and the hidden posts that stay inside a story from other sources, by story id or headline. */
  hiddenPosts: number;
  /** How many hidden-source posts sit inside stories that stay on the page. */
  inStories: number;
}

/** The model without the hidden sources' single posts and the stories made only of them. Same object when nothing is hidden. */
export function applySourceFilter(m: DailyModel, hidden: ReadonlySet<string>): Filtered {
  if (hidden.size === 0) return { model: m, hiddenPosts: 0, inStories: 0 };
  const isHidden = (p: ReadingPost): boolean => hidden.has(sourceKey(p));
  let gone = 0;
  let inStories = 0;
  const keep = (cs: readonly Cluster[]): Cluster[] =>
    cs.filter((c) => {
      const n = c.posts.filter(isHidden).length;
      if (n === c.posts.length) {
        gone += n;
        return false;
      }
      inStories += n;
      return true;
    });
  const mixed = m.mixed.filter((p) => !isHidden(p));
  gone += m.mixed.length - mixed.length;
  const model: DailyModel = { ...m, front: keep(m.front), kept: keep(m.kept), rest: keep(m.rest), mixed };
  model.postCount = Math.max(0, m.postCount - gone);
  return { model, hiddenPosts: gone, inStories };
}

// The hidden sources of each edition, kept in module memory like the scroll position: the Daily's view is made again each time it is shown, and the choice must survive that, but not the session.
const MAX_EDITIONS = 20;
const memory = new Map<string, Set<string>>();
const memKey = (edition: number | null | undefined): string => String(edition ?? "now");
export const hiddenSources = (edition: number | null | undefined): ReadonlySet<string> => memory.get(memKey(edition)) ?? new Set();
export function setHiddenSources(edition: number | null | undefined, keys: Iterable<string>): void {
  const k = memKey(edition);
  const set = new Set(keys);
  memory.delete(k);
  if (set.size === 0) return;
  memory.set(k, set);
  while (memory.size > MAX_EDITIONS) memory.delete(memory.keys().next().value as string);
}
export const clearHiddenSources = (): void => memory.clear();
