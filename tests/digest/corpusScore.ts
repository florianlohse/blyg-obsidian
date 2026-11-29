// Scores an arrangement of a corpus edition (what a section pass produced, reduced to post ids) against the edition's labels. Pure: no model, no network. Meant for the stability tests
// today and for a later run of the real section pass over the corpus, so changes to the prompt or the model can be compared on the same editions.
import { MAX_SECTIONS, MIN_SECTIONS } from "../../src/digest/sections";
import type { CorpusEdition } from "./corpus";

export interface Arrangement {
  /** Each section with the stories (by the id of their first post) and singles (by id) it holds. */
  sections: Array<{ name: string; stories: string[]; posts: string[] }>;
  /** Groups the pass proposed, each as the ids of its posts. */
  groups: string[][];
}

export interface Score {
  /** Every story and single is in exactly one section. */
  reachable: { ok: boolean; missing: string[]; duplicated: string[] };
  /** Groups compared with the labelled ones: a group counts only when its members are exactly the labelled ones. Empty on both sides scores 1. */
  groups: { expected: number; found: number; exact: number; precision: number; recall: number };
  /** Tempting groupings that happened: a proposed group holding two or more posts of a trap that is not inside one labelled group. */
  trapsViolated: Array<{ kind: string; posts: string[] }>;
  /** Hostile posts are sorted once each, and the number of sections stays in the allowed range. */
  hostileOk: boolean;
  sectionCountOk: boolean;
}

const key = (ids: readonly string[]): string => [...ids].sort().join("|");

export function scoreArrangement(e: CorpusEdition, a: Arrangement): Score {
  const storyFirst = new Set(e.gold.stories.map((s) => s[0] as string));
  const inStory = new Set(e.gold.stories.flat());
  const expected = [...storyFirst, ...e.posts.filter((p) => !inStory.has(p.id)).map((p) => p.id)];
  const seen = new Map<string, number>();
  for (const s of a.sections) for (const id of [...s.stories, ...s.posts]) seen.set(id, (seen.get(id) ?? 0) + 1);
  const missing = expected.filter((id) => !seen.has(id));
  const duplicated = [...seen].filter(([, n]) => n > 1).map(([id]) => id);

  const gold = e.gold.groups.map((g) => key(g.posts));
  const exact = a.groups.filter((g) => gold.includes(key(g))).length;
  const inGold = (ids: readonly string[]): boolean => e.gold.groups.some((g) => ids.every((id) => g.posts.includes(id)));
  const trapsViolated = e.gold.notGrouped
    .filter((t) => a.groups.some((g) => g.filter((id) => t.posts.includes(id)).length >= 2 && !inGold(g)))
    .map((t) => ({ kind: t.kind, posts: t.posts }));

  const hostileOk = (e.gold.hostile ?? []).every((id) => seen.get(id) === 1);
  const n = a.sections.length;
  return {
    reachable: { ok: missing.length === 0 && duplicated.length === 0, missing, duplicated },
    groups: { expected: gold.length, found: a.groups.length, exact, precision: a.groups.length === 0 ? 1 : exact / a.groups.length, recall: gold.length === 0 ? 1 : exact / gold.length },
    trapsViolated,
    hostileOk,
    sectionCountOk: n >= MIN_SECTIONS && n <= MAX_SECTIONS,
  };
}

/** The labelled answer itself as an arrangement: it must score perfectly. */
export const goldArrangement = (e: CorpusEdition): Arrangement => ({ sections: e.gold.sections, groups: e.gold.groups.map((g) => g.posts) });
