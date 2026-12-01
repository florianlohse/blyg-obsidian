// The window rule of an edition. An edition made before 2 December 2026's change keeps the older rule (a post belongs by when this device first saw it, `observedAt`); an edition made after it
// carries the rule WINDOW_BY_CREATED: a post belongs by its effective time, the author's creation date as long as it is not later than `observedAt` (a future date counts at import time).
import type { ReadingPost } from "../studio/reading";

/** The value of an edition's `win`: the window follows the creation date (increment 3b). An edition without it was made under the older rule and keeps it, so nothing paid disappears from it. */
export const WINDOW_BY_CREATED = 2;

const time = (iso: string | null): number | null => {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** A post's effective time (decision G1): `created`, never later than `observedAt`; no usable `created`: `observedAt`; neither: 0. */
export function effectiveTime(p: Pick<ReadingPost, "created" | "observedAt">): number {
  const seen = time(p.observedAt);
  const made = time(p.created);
  if (made === null) return seen ?? 0;
  return seen === null ? made : Math.min(made, seen);
}
