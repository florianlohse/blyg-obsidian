// One Refresh tap does it all: a tap in the Feed also refreshes the Digest, and a tap in the Digest also refreshes the Feed. The two are never on screen at once (one leaf shows
// one of them), so the other side is told by a flag that it takes when it next opens: it then runs its own Refresh once (its Studio ask is skipped by the 60 s pause when the
// first side just asked, so this costs one list read and, for the Digest, the automatic write by its usual rules). A side that is open elsewhere (another leaf) is refreshed at once.
// Only a tapped Refresh sets a flag; the refresh a flag causes never sets one back, so the two cannot ping-pong. Nothing is stored: a restart forgets it.
export type Side = "feed" | "digest";

const open: Record<Side, Set<() => void>> = { feed: new Set(), digest: new Set() };
const pending: Record<Side, number> = { feed: 0, digest: 0 };
const WITHIN_MS = 10 * 60_000; // a flag older than this is stale: the next open reads as it always did

/** A view of `side` that is open registers how to refresh it; returns the unregister. */
export function registerOpen(side: Side, refresh: () => void): () => void {
  open[side].add(refresh);
  return () => void open[side].delete(refresh);
}

/** The person tapped Refresh on `from`: the other side is refreshed now when it is open, else when it next opens. */
export function tapped(from: Side, now: number = Date.now()): void {
  const other: Side = from === "feed" ? "digest" : "feed";
  if (open[other].size > 0) open[other].forEach((f) => f());
  else pending[other] = now;
}

/** True once when `side` has a refresh waiting (a tap on the other side since it last opened). */
export function take(side: Side, now: number = Date.now()): boolean {
  const at = pending[side];
  pending[side] = 0;
  return at > 0 && now - at <= WITHIN_MS;
}

/** For tests. */
export function forgetCross(): void {
  open.feed.clear();
  open.digest.clear();
  pending.feed = 0;
  pending.digest = 0;
}
