// Why a check fails, per id (the digest report): when I1-lines or I3-groups fail, what the edition's record holds for the post or group (section, group, lines) and where the page drew it.
// Ids, section names and counts only: never a post's text or an author's name. Pure.
import type { PageFacts, RecordFacts } from "./report";
import type { Section } from "./sections";
import type { ReadingPost } from "../studio/reading";
import { livePosts } from "./daily";
import { postTime } from "./cluster";
import { effectiveTime } from "./windowRule";

/** How many ids of one kind are listed; the rest are counted. */
export const WHY_SHOWN = 8;

const more = (n: number): string[] => (n > 0 ? [`… and ${n} more`] : []);

/** True for a post the page can draw (it counts for this edition's window). Everything, when the page did not say (an older fixture). */
export function drawable(page: Pick<PageFacts, "liveIds">): (id: string) => boolean {
  if (page.liveIds === undefined) return () => true;
  const live = new Set(page.liveIds);
  return (id) => live.has(id);
}

/** Why the page does not count a held post for this edition's window (null: it does), in the order the page decides: `livePosts` in src/digest/daily.ts. `byCreated`: the edition's rule (src/digest/windowRule.ts). */
export function whyNotLive(p: ReadingPost, since: number, until: number, byCreated: boolean): string | null {
  if (p.own === true) return "own";
  if (p.subscriptionId === "") return "no-subscription";
  if (p.withdrawn) return "withdrawn";
  if (livePosts([p], since, until, byCreated).length > 0) return null;
  const at = byCreated ? effectiveTime(p) : postTime(p);
  return at < since ? "before-window" : "after-window";
}

/** The recorded single posts the page leaves out (held, but not counted for the window), with the reason and what the record holds for them. An observation, not a failure. */
export function leftOutOf(page: Pick<PageFacts, "notLive">, rec: RecordFacts | null): Array<{ id: string; reason: string; section: string; group: string }> {
  if (!rec || !page.notLive) return [];
  const notLive = page.notLive;
  return rec.singleIds.filter((p) => notLive[p] !== undefined).map((p) => ({ id: p, reason: notLive[p] as string, section: rec.sectionOf?.[p] ?? "none", group: rec.groupOf?.[p] ?? "none" }));
}

export function checkWhy(page: PageFacts, rec: RecordFacts | null): string[] {
  if (!rec) return [];
  const held = new Set(page.list?.ids ?? []);
  const can = drawable(page);
  const out: string[] = [];

  // I1-lines: a single post that has a line in the record, is held, and whose line the page did not draw.
  const singles = new Set(rec.singleIds);
  const drawnLines = new Set(page.drawnLines);
  const missing = rec.linedIds.filter((p) => singles.has(p) && held.has(p) && can(p) && !drawnLines.has(p));
  for (const p of missing.slice(0, WHY_SHOWN)) out.push(`line-missing ${p}: record_section=${rec.sectionOf?.[p] ?? "none"} record_group=${rec.groupOf?.[p] ?? "none"} drawn_as=${page.drawnWhere?.[p] ?? "nowhere"}`);
  out.push(...more(missing.length - WHY_SHOWN));

  // I3-groups: a recorded group whose members are all held and that the page does not draw as a group.
  const drawnGroups = new Set((page.sections ?? []).flatMap((s) => s.groupIds));
  const lost = rec.groups.filter((g) => g.posts.every((p) => held.has(p) && can(p)) && !drawnGroups.has(g.id));
  for (const g of lost.slice(0, WHY_SHOWN)) {
    const bySection = new Map<string, number>();
    for (const p of g.posts) bySection.set(rec.sectionOf?.[p] ?? "none", (bySection.get(rec.sectionOf?.[p] ?? "none") ?? 0) + 1);
    const spread = [...bySection].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([n, k]) => `${n}:${k}`).join(",");
    const lined = new Set(rec.linedIds);
    out.push(`group-not-drawn ${g.id}: members=${g.posts.length} held=${g.posts.filter((p) => held.has(p)).length} record_sections=${spread} lines=${g.posts.filter((p) => lined.has(p)).length} drawn_members=${g.posts.filter((p) => page.drawnWhere?.[p] !== undefined).length}`);
  }
  out.push(...more(lost.length - WHY_SHOWN));
  return out;
}

/** Where the page drew each post: `group:<id>` (a drawn group of a section), `section:<name>`, `mixed` (the Mixed bag) or `story:<id>`. */
export function drawnWhereOf(sections: readonly Section[] | null, mixed: readonly Pick<ReadingPost, "remoteId">[], stories: ReadonlyArray<{ id?: string; posts: readonly Pick<ReadingPost, "remoteId">[] }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of sections ?? []) {
    for (const p of s.posts ?? []) out[p] = `section:${s.name}`;
    for (const g of s.groups ?? []) for (const p of g.posts) out[p] = `group:${g.id}`;
  }
  for (const p of mixed) out[p.remoteId] ??= "mixed";
  for (const c of stories) for (const p of c.posts) out[p.remoteId] = `story:${c.id ?? "?"}`;
  return out;
}

/** The page's `liveIds` and `notLive` facts for the held posts (see `PageFacts`). */
export function liveFacts(posts: readonly ReadingPost[], since: number, until: number, byCreated: boolean): { liveIds: string[]; notLive: Record<string, string> } {
  const liveIds: string[] = [];
  const notLive: Record<string, string> = {};
  for (const p of posts) {
    const why = whyNotLive(p, since, until, byCreated);
    if (why === null) liveIds.push(p.remoteId);
    else notLive[p.remoteId] = why;
  }
  return { liveIds, notLive };
}
