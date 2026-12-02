// Why a check fails, per id (the digest report): when I1-lines or I3-groups fail, what the edition's record holds for the post or group (section, group, lines) and where the page drew it.
// Ids, section names and counts only: never a post's text or an author's name. Pure.
import type { PageFacts, RecordFacts } from "./report";
import type { Section } from "./sections";
import type { ReadingPost } from "../studio/reading";

/** How many ids of one kind are listed; the rest are counted. */
export const WHY_SHOWN = 8;

const more = (n: number): string[] => (n > 0 ? [`… and ${n} more`] : []);

export function checkWhy(page: PageFacts, rec: RecordFacts | null): string[] {
  if (!rec) return [];
  const held = new Set(page.list?.ids ?? []);
  const out: string[] = [];

  // I1-lines: a single post that has a line in the record, is held, and whose line the page did not draw.
  const singles = new Set(rec.singleIds);
  const drawnLines = new Set(page.drawnLines);
  const missing = rec.linedIds.filter((p) => singles.has(p) && held.has(p) && !drawnLines.has(p));
  for (const p of missing.slice(0, WHY_SHOWN)) out.push(`line-missing ${p}: record_section=${rec.sectionOf?.[p] ?? "none"} record_group=${rec.groupOf?.[p] ?? "none"} drawn_as=${page.drawnWhere?.[p] ?? "nowhere"}`);
  out.push(...more(missing.length - WHY_SHOWN));

  // I3-groups: a recorded group whose members are all held and that the page does not draw as a group.
  const drawnGroups = new Set((page.sections ?? []).flatMap((s) => s.groupIds));
  const lost = rec.groups.filter((g) => g.posts.every((p) => held.has(p)) && !drawnGroups.has(g.id));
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
