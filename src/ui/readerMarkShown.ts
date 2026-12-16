// #260: mark every post the Feed currently shows as read, in one action. The list is fixed first (a post that leaves an "Unread only" view while the marks go
// through is still marked, and a newer post that arrives meanwhile is not), then the marks go one after the other with a pause, like the Daily's queue
// (digest/markQueue.ts): one Studio write each, nothing in a burst. The first refusal stops the rest. Pure: the mark, the clock and the pause are injected.
import { isUnread, type ReadingPost } from "../studio/reading";
import { MARK_GAP_MS } from "../digest/markQueue";

/** The posts of `shown` a mark would change: unread, not withdrawn, not the owner's own (the same rule as the Daily's queue). */
export const toMark = (shown: readonly ReadingPost[]): ReadingPost[] => shown.filter((p) => isUnread(p) && !p.withdrawn && p.own !== true);

/** The button's text: "Mark 12 as read" (the whole list when no choice narrows it, otherwise "shown"). */
export const markShownLabel = (n: number, filtered: boolean): string => (filtered ? `Mark ${n} shown as read` : `Mark ${n} as read`);

export interface MarkShownDeps {
  /** The reader's own mark (shown at once, put back when the Studio refuses). */
  setRead(post: ReadingPost): Promise<void>;
  /** The post's read state now, after `setRead` came back (a refused mark has been put back). */
  isRead(post: ReadingPost): boolean;
  sleep(ms: number): Promise<void>;
}

export interface MarkShownResult {
  marked: number;
  /** Posts not marked because a refusal stopped the run. */
  left: number;
}

export async function markShown(shown: readonly ReadingPost[], deps: MarkShownDeps): Promise<MarkShownResult> {
  const batch = toMark(shown);
  let marked = 0;
  for (const [i, p] of batch.entries()) {
    if (i > 0) await deps.sleep(MARK_GAP_MS);
    await deps.setRead(p);
    if (!deps.isRead(p)) return { marked, left: batch.length - marked };
    marked++;
  }
  return { marked, left: 0 };
}

/** The line that says how it went. */
export const markShownNote = (r: MarkShownResult): string =>
  r.left > 0 ? `Marked ${r.marked} as read. ${r.left} were not marked: the Studio refused one, so the rest stayed unread.` : r.marked === 1 ? "Marked 1 post as read." : `Marked ${r.marked} posts as read.`;

export interface ShownMarker extends MarkShownDeps {
  /** Say how it went (the reader's status line or a notice). */
  say(text: string): void;
  /** Draw the list again (a mark changes what an "Unread only" view holds). */
  repaint(): void;
  /** One run at a time. */
  busy: { on: boolean };
}

/** What the filter row's button needs: how many posts a mark would change, and the action. The list is fixed when the button is pressed. */
export function shownMarker(shown: readonly ReadingPost[], d: ShownMarker): { count: number; run: () => void } {
  return {
    count: d.busy.on ? 0 : toMark(shown).length,
    run: () => {
      if (d.busy.on) return;
      d.busy.on = true;
      void markShown(shown, d)
        .then((r) => d.say(markShownNote(r)))
        .finally(() => {
          d.busy.on = false;
          d.repaint();
        });
    },
  };
}
