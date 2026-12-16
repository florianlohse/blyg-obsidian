// The last row of the Feed's Sort & filter controls: how many posts the choices leave (#209), and the button that lifts them again. Drawn into the chips row.
// The count is the size of the whole result, not of the first screenful that has been drawn, and it is not the number of active choices.
import { markShownLabel } from "./readerMarkShown";

/** "87 posts" when nothing is held back, "12 of 87 posts" when the choices keep only some, "0 of 87 posts" when they keep none. */
export function countText(shown: number, total: number): string {
  const posts = (n: number): string => (n === 1 ? "1 post" : `${n} posts`);
  return shown === total ? posts(total) : `${shown} of ${posts(total)}`;
}

export interface FilterTail {
  /** How many posts the list shows under the choices (the Saved view: how many are saved). */
  shown: number;
  /** How many posts the reader holds. */
  total: number;
  /** A choice differs from the start (the order does not count): the Clear button is offered. */
  filtered: boolean;
  /** The reader's own button maker (it keeps the look and the touch size of the other buttons). */
  button: (text: string, onClick: () => void, opts: { cls: string; title: string }) => HTMLElement;
  clear: () => void;
  /** #260: the posts the list shows that a mark would change, and what the button does. Absent or 0: no button. */
  markShown?: { count: number; run: () => void };
}

export function drawFilterTail(chips: HTMLElement, o: FilterTail): void {
  chips.createSpan({ cls: "blyg-reader-count", text: countText(o.shown, o.total), attr: { role: "status", "aria-live": "polite" } });
  if (o.markShown && o.markShown.count > 0) o.button(markShownLabel(o.markShown.count, o.filtered), o.markShown.run, { cls: "blyg-reader-chip-markshown", title: "Mark the posts listed here as read, one after the other" });
  if (o.filtered) o.button("Clear filter", o.clear, { cls: "blyg-reader-chip-clear", title: "Lift every choice again (the order stays)" });
}
