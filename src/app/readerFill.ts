// The first fill (increment 3c): a walk of the Studio's reading list down to the start of the digest's window, not just the newest 200. The list comes newest first (by `observedAt`, the API's
// only order), so a post whose effective time is inside the window has an `observedAt` inside it too: the walk stops at the first page that ends before the window's start. Pure of Obsidian: the
// client is injected. Never more than FILL_MAX_PAGES pages; hitting the cap is told ("capped"), not hidden. A walk cut off by an error keeps the pages it read.
import type { StudioClient } from "../studio/client";
import type { ReadingPost } from "../studio/reading";
import type { StudioResult } from "../studio/types";
import { effectiveTime } from "../digest/windowRule";

/** The most pages one fill reads: 12 x 100 = 1200 posts, the size of what a device keeps (RETAIN_MAX). */
export const FILL_MAX_PAGES = 12;
const PAGE = 100;
/**
 * Pages read past the first cap, keeping only what can belong to the window. The list is ordered by `observedAt`, and a blyg that re-versions or the Studio that re-imports many OLD posts gives them a
 * fresh `observedAt` (measured: 318 of 400 rows from one blyg, created days earlier); they sit on top of the list yet belong to no recent edition, and nothing but reading past them reaches the real window.
 * These rows are read and dropped, never held (so the pool and memory stay bounded). 48 x 100 = 4800 more rows.
 */
export const FILL_SKIM_PAGES = 48;

/** How a walk down ended: `reached` the window's start, the list `ended`, hit its page cap (`capped`), or was cut off (`interrupted`). `oldest`: the oldest `observedAt` it read. */
export interface FillInfo {
  oldest: number | null;
  ended: boolean;
  reached: boolean;
  capped: boolean;
  interrupted: boolean;
}

export interface FillWalk {
  posts: ReadingPost[];
  unreadable: number;
  fill: FillInfo;
  /** Where the walk ended, for "Load older posts" (null: the list ended). */
  next: string | null;
}

const keyOf = (p: ReadingPost): string => `${p.subscriptionId}/${p.remoteId}`;

export async function walkDown(client: Pick<StudioClient, "listReading">, o: { downTo: number; maxPages?: number; skimPages?: number; pageSize?: number; onProgress?: (posts: ReadingPost[]) => void }): Promise<StudioResult<FillWalk>> {
  let sofar: ReadingPost[] = [];
  const stopAfter = (page: ReadingPost[]): boolean => {
    const last = page[page.length - 1];
    const t = last ? Date.parse(last.observedAt) : NaN;
    return Number.isFinite(t) && t < o.downTo; // strictly before: rows at the start's own instant, on either side of a page boundary, are read
  };
  const first = await client.listReading(o.maxPages ?? FILL_MAX_PAGES, (rows) => ((sofar = rows), o.onProgress?.(rows)), { pageSize: o.pageSize ?? PAGE, stopAfter });
  let oldestRead: number | null = null;
  let res = first;
  if (first.kind === "ok" && !first.value.complete && !first.value.stopped && first.value.next !== null) {
    // Past the cap: keep reading, but hold only rows whose effective time (never later than `observedAt`) is inside the window. A failure here keeps what was read and ends as "capped", as before.
    const kept: ReadingPost[] = [];
    let cursor: string | null = first.value.next;
    let ended = false;
    let reached = false;
    for (let i = 0; i < (o.skimPages ?? FILL_SKIM_PAGES) && cursor !== null; i++) {
      const more = await client.listReading(1, undefined, { pageSize: o.pageSize ?? PAGE, stopAfter, cursor });
      if (more.kind !== "ok") break;
      for (const p of more.value.posts) {
        const t = Date.parse(p.observedAt);
        if (Number.isFinite(t) && (oldestRead === null || t < oldestRead)) oldestRead = t;
        if (effectiveTime(p) >= o.downTo) kept.push(p);
      }
      cursor = more.value.next;
      ended = more.value.complete;
      reached = more.value.stopped;
      if (ended || reached) break;
    }
    res = { kind: "ok", value: { ...first.value, posts: [...first.value.posts, ...kept], complete: ended, stopped: reached, next: cursor } };
  }
  const once = (rows: readonly ReadingPost[]): ReadingPost[] => [...new Map(rows.map((p) => [keyOf(p), p] as const)).values()];
  const oldestOf = (rows: readonly ReadingPost[]): number | null => {
    const t = rows.map((p) => Date.parse(p.observedAt)).filter((x) => Number.isFinite(x));
    return t.length ? Math.min(...t) : null;
  };
  if (res.kind === "ok") {
    const posts = once(res.value.posts);
    const oldest = [oldestOf(posts), oldestRead].filter((x): x is number => x !== null);
    return { kind: "ok", value: { posts, unreadable: res.value.unreadable, next: res.value.next ?? null, fill: { oldest: oldest.length ? Math.min(...oldest) : null, ended: res.value.complete, reached: res.value.stopped, capped: !res.value.complete && !res.value.stopped, interrupted: false } } };
  }
  // Cut off after some pages (the list kept changing, the Studio stopped answering): keep what was read and say so; the next Refresh walks down again.
  if (sofar.length > 0) {
    const posts = once(sofar);
    return { kind: "ok", value: { posts, unreadable: 0, next: null, fill: { oldest: oldestOf(posts), ended: false, reached: false, capped: false, interrupted: true } } };
  }
  return res;
}
