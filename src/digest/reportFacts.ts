// The facts "Copy a report" takes from what the device already holds (the saved list, the edition's record, the posts of the window). Pure. Counts and ids only: no post text,
// no author name; a blyg shows only as a short hash of its subscription id.
import { CACHE_POSTS } from "../ui/readerCache";
import type { ReadingPost } from "../studio/reading";
import { livePosts } from "./daily";
import type { EditionRec } from "./edition";
import type { ListFacts, PostFacts, RecordFacts } from "./report";

const DAY = 86_400_000;
const time = (iso: string | null): number | null => {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** A short, stable hash (FNV-1a, six hex digits) of an id, so two reports can be compared without naming the blyg. */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 6);
}

/** The saved list as counts and ids. `savedAt`: when it was saved (null: unknown). */
export function listFactsOf(posts: readonly ReadingPost[], savedAt: number | null): ListFacts {
  const times = posts.map((p) => time(p.observedAt)).filter((t): t is number => t !== null);
  return { ids: posts.map((p) => p.remoteId), count: posts.length, cap: CACHE_POSTS, oldestObservedAt: times.length ? Math.min(...times) : null, savedAt, bytes: JSON.stringify(posts).length };
}

/** The versions of the window's posts, and the backlog: posts created more than two days before the window's start, per blyg. */
export function postFactsOf(posts: readonly ReadingPost[], since: number, until: number): PostFacts {
  const live = livePosts(posts, since, until);
  const old = new Map<string, number>();
  let revised = 0;
  for (const p of live) {
    const made = time(p.created);
    if (made === null) continue;
    if (p.version > 1 && made < since) revised++;
    if (made < since - 2 * DAY) {
      const k = shortHash(p.subscriptionId);
      old.set(k, (old.get(k) ?? 0) + 1);
    }
  }
  return {
    inWindow: live.length,
    v1: live.filter((p) => p.version <= 1).length,
    v2: live.filter((p) => p.version === 2).length,
    more: live.filter((p) => p.version > 2).length,
    read: live.filter((p) => p.readVersion !== null).length,
    revisedOlderThanSince: revised,
    backlog: [...old].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([blyg, older]) => ({ blyg, older })),
  };
}

/** The edition's record as the report reads it. */
export function recordFactsOf(rec: EditionRec | null): RecordFacts | null {
  if (!rec) return null;
  const byGroup = new Map<string, string[]>();
  for (const [post, g] of Object.entries(rec.postGroups ?? {})) byGroup.set(g, [...(byGroup.get(g) ?? []), post]);
  return {
    id: rec.id,
    createdAt: rec.createdAt,
    stories: rec.stories.map((x) => ({ id: x.id, posts: x.posts, ...(x.textKey ? { textKey: x.textKey } : {}), ...(x.textPosts ? { textPosts: x.textPosts } : {}), ...(x.section ? { section: x.section } : {}) })),
    singles: rec.mixed.length,
    singlesSectioned: Object.keys(rec.postSections ?? {}).length,
    singlesLined: Object.keys(rec.postLines ?? {}).length,
    singleIds: rec.mixed,
    linedIds: Object.keys(rec.postLines ?? {}),
    groups: [...byGroup].map(([id, posts]) => ({ id, posts })),
    order: rec.sections ?? [],
    ...(rec.auto ? { auto: rec.auto.note ?? "" } : {}),
    ...(rec.editor ? { editor: rec.editor } : {}),
    ...(rec.usage ? { usage: rec.usage } : {}),
  };
}
