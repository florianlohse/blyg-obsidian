// "Catch up": posts written before the edition's day that reached this device during it, and that the reader has not read. Offered as something to catch up on, not framed as missing. One pure
// function for the page and the report. Only for an edition with the creation-date rule (the caller asks only then); a post inside the window by its effective time is in the edition itself.
import { isUnread, type ReadingPost } from "../studio/reading";
import { effectiveTime } from "./windowRule";

/** How many blygs the page's line names (the rest are counted: "and K more blygs"). */
export const CATCH_UP_NAMES = 2;

export interface CatchUpBlyg {
  /** The subscription id: what "Open in Feed" filters by. */
  id: string;
  name: string;
  n: number;
}

/** Held posts whose `observedAt` lies in [since, until], whose effective time lies before `since`, and that are unread; per blyg, the largest first (ties by name). */
export function catchUpOf(posts: readonly ReadingPost[], since: number, until: number): CatchUpBlyg[] {
  const by = new Map<string, CatchUpBlyg>();
  for (const p of posts) {
    if (p.own === true || p.subscriptionId === "" || p.withdrawn || !isUnread(p)) continue;
    const seen = Date.parse(p.observedAt);
    if (!Number.isFinite(seen) || seen < since || seen > until || effectiveTime(p) >= since) continue;
    const b = by.get(p.subscriptionId) ?? { id: p.subscriptionId, name: p.subscriptionTitle || p.origin || "", n: 0 };
    b.n++;
    by.set(p.subscriptionId, b);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
