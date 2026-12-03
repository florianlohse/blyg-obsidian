// The facts "Copy a report" takes from what the device already holds (the saved list, the edition's record, the posts of the window). Pure. Counts and ids only: no post text,
// no author name; a blyg shows only as a short hash of its subscription id.
import { CACHE_POSTS } from "../ui/readerCache";
import type { ReadingPost } from "../studio/reading";
import { livePosts } from "./daily";
import type { EditionRec } from "./edition";
import type { ListFacts, PostFacts, RecordFacts } from "./report";
import { catchUpOf } from "./catchUp";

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

/** The most posts of one blyg created within `span` ms of each other (two pointers over the sorted creation times). */
function mostWithin(times: readonly number[], span: number): number {
  const t = [...times].sort((a, b) => a - b);
  let best = 0;
  for (let lo = 0, hi = 0; hi < t.length; hi++) {
    while ((t[hi] as number) - (t[lo] as number) > span) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}
const HOUR = 3_600_000;
/** The days the report counts creation dates over, ending on the window's last day. */
export const CREATED_DAYS = 4;
const day = (t: number): string => new Date(t).toISOString().slice(0, 10);

/**
 * The versions of the window's posts, where they come from and how old they are (report v3): all counts, ids and short hashes, never a post's text or a blyg's name.
 * `backlog`: per blyg, the posts created more than two days before the window's start. `byCreated`: the edition's window follows the creation date (src/digest/windowRule.ts); else `observedAt`.
 */
export function postFactsOf(posts: readonly ReadingPost[], since: number, until: number, byCreated = false): PostFacts {
  const live = livePosts(posts, since, until, byCreated);
  const old = new Map<string, number>();
  const per = new Map<string, number>();
  const createdBy = new Map<string, number[]>();
  const firstDay = Math.floor(until / DAY) * DAY - (CREATED_DAYS - 1) * DAY;
  const days = Array.from({ length: CREATED_DAYS }, (_, i) => ({ day: day(firstDay + i * DAY), n: 0 }));
  const gaps = { v1: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 }, v2plus: { lt1h: 0, lt1d: 0, lt2d: 0, ge2d: 0 } };
  let revised = 0;
  let older = 0;
  let missing = 0;
  let after = 0;
  let candidates = 0;
  let unreadV2 = 0;
  for (const p of live) {
    const k = shortHash(p.subscriptionId);
    per.set(k, (per.get(k) ?? 0) + 1);
    if (p.readVersion !== null && p.readVersion < p.version) candidates++;
    if (p.readVersion === null && p.version >= 2) unreadV2++;
    const made = time(p.created);
    if (made === null) {
      missing++;
      continue;
    }
    createdBy.set(k, [...(createdBy.get(k) ?? []), made]);
    if (p.version > 1 && made < since) revised++;
    if (made < since - 2 * DAY) old.set(k, (old.get(k) ?? 0) + 1);
    if (made < firstDay) older++;
    else if (made < firstDay + CREATED_DAYS * DAY) (days[Math.floor((made - firstDay) / DAY)] as { n: number }).n++;
    const seen = time(p.observedAt);
    if (seen === null) continue;
    if (made > seen) {
      after++;
      continue;
    }
    const g = seen - made;
    const b = p.version <= 1 ? gaps.v1 : gaps.v2plus;
    if (g < HOUR) b.lt1h++;
    else if (g < DAY) b.lt1d++;
    else if (g < 2 * DAY) b.lt2d++;
    else b.ge2d++;
  }
  const biggest = (span: number): { blyg: string; n: number } => {
    let best = { blyg: "none", n: 0 };
    for (const [k, t] of [...createdBy].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const n = mostWithin(t, span);
      if (n > best.n) best = { blyg: k, n };
    }
    return best;
  };
  const byHash = (m: Map<string, number>) => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    inWindow: live.length,
    v1: live.filter((p) => p.version <= 1).length,
    v2: live.filter((p) => p.version === 2).length,
    more: live.filter((p) => p.version > 2).length,
    read: live.filter((p) => p.readVersion !== null).length,
    revisedOlderThanSince: revised,
    backlog: byHash(old).map(([blyg, n]) => ({ blyg, older: n })),
    createdDays: days,
    createdOlder: older,
    createdMissing: missing,
    createdAfterObserved: after,
    perBlyg: byHash(per).map(([blyg, n]) => ({ blyg, n })),
    burst: { hour: biggest(HOUR), day: biggest(DAY) },
    correctionCandidates: candidates,
    unreadV2Plus: unreadV2,
    catchUp: byCreated ? catchUpOf(posts, since, until).map((c) => ({ blyg: shortHash(c.id), n: c.n })).sort((a, b) => (a.blyg < b.blyg ? -1 : 1)) : [],
    gaps,
  };
}

/** The recorded stories the page does not draw, split by whether this device holds any member of them (`held`: the ids this device holds). */
export function undrawnStories(recorded: ReadonlyArray<{ id: string; posts: readonly string[] }>, drawn: ReadonlySet<string>, held: ReadonlySet<string>): { noMemberHeld: number; someMemberHeld: number } {
  const out = { noMemberHeld: 0, someMemberHeld: 0 };
  for (const s of recorded) {
    if (drawn.has(s.id)) continue;
    if (s.posts.some((p) => held.has(p))) out.someMemberHeld++;
    else out.noMemberHeld++;
  }
  return out;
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
    sectionOf: { ...(rec.postSections ?? {}) },
    groupOf: { ...(rec.postGroups ?? {}) },
    order: rec.sections ?? [],
    ...(rec.auto ? { auto: rec.auto.note ?? "", ...(rec.auto.by ? { autoBy: rec.auto.by } : {}) } : {}),
    ...(rec.editor ? { editor: rec.editor } : {}),
    ...(rec.usage ? { usage: rec.usage } : {}),
  };
}
