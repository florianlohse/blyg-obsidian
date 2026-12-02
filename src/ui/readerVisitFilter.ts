// The Feed's temporary "this visit" filter, set by the Digest's "Catch up … Open in Feed". It lives in memory only: it is never saved, so the Feed's saved (and synced) filter is untouched and
// one tap cannot leave the Feed filtered on every device. Cleared by "Show all", by leaving the Feed, by switching the reader back to the Digest, and by closing the Feed's leaf.
import type { WorkspaceLeaf } from "obsidian";
import type { FeedFilter } from "./readerFeed";

export interface Visit {
  /** The subscription id. */
  source: string;
  name: string;
}

let visit: Visit | null = null;

export const visitFilter = (): Visit | null => visit;
export const setVisitFilter = (v: Visit): void => void (visit = v);
export const clearVisitFilter = (): void => void (visit = null);

/** The saved filter with this visit's blyg over its source; the very same object when no visit is on. Never changes `f`. */
export const visitedFilter = (f: FeedFilter): FeedFilter => (visit ? { ...f, source: visit.source } : f);

/** "Showing <blyg> only · Show all" above the list; nothing when no visit is on. `redraw`: draw the list again once the filter is lifted. */
export function drawVisitChip(into: HTMLElement, redraw: () => void): void {
  if (!visit) return;
  const row = into.createDiv({ cls: "blyg-reader-note blyg-reader-visit" });
  row.createSpan({ text: `Showing ${visit.name} only · ` });
  const all = row.createEl("button", { text: "Show all", cls: "blyg-reader-btn", attr: { title: "Show every blyg again" } });
  all.addEventListener("click", () => (clearVisitFilter(), redraw()));
}

/** The Digest's "Open in Feed": show only this blyg for this visit. The reader's mode becomes the Feed when its view opens (as for the Feed button). */
export async function openFeedFor(leaf: Pick<WorkspaceLeaf, "setViewState">, blyg: { id: string; name: string }): Promise<void> {
  setVisitFilter({ source: blyg.id, name: blyg.name });
  await leaf.setViewState({ type: "blyg-reader", active: true });
}
