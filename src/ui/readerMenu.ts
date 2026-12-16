// The feed header's menu (mockup 5B): a hamburger button at the right end of the header's FIRST row, after the Feed | Digest toggle (the same edge as the Daily's), and the panel it
// unfolds under the status row with the sort and filter controls, Sources and an Advanced feed settings shortcut as Menu 1 rows (ui/menuRow.ts). The toggle and Refresh stay in the header. Drawing only; what each
// row does is handed in. Whether the panel is open is kept by the view (`state`), so a redraw of the header keeps it.
import { setIcon } from "obsidian";
import { drawMenuRow } from "./menuRow";

export interface FeedMenu {
  state: { open: boolean };
  /** Draw the header again (the panel is folded or unfolded). */
  repaint: () => void;
  /** The sort and filter controls, drawn straight into the panel (#450); null when there is nothing to sort or filter yet. */
  controls: ((panel: HTMLElement) => void) | null;
  sources: () => void;
  /** #261: the "Search posts" row (absent when the Reader cannot search). */
  search?: () => void;
  /** Absent: no "Advanced feed settings" row. Opens the plugin's settings at the Feed's part. */
  settings?: () => void;
}

/** The hamburger, in `row` (call it last, after the toggle). */
export function drawMenuButton(row: HTMLElement, m: FeedMenu): HTMLElement {
  const b = row.createEl("button", { cls: "blyg-reader-menubtn clickable-icon", attr: { "aria-label": "Menu", title: "Menu: sort and filter, sources, advanced settings", "aria-expanded": String(m.state.open) } });
  setIcon(b, "menu");
  b.addEventListener("click", () => {
    m.state.open = !m.state.open;
    m.repaint();
  });
  return b;
}

/** The unfolded panel, at the end of `header`; nothing while folded. Choosing a row folds the panel again. */
export function drawMenuPanel(header: HTMLElement, m: FeedMenu): void {
  if (!m.state.open) return;
  const panel = header.createDiv({ cls: "blyg-reader-menu blyg-menu", attr: { role: "menu" } });
  const pick = (run: () => void) => (): void => {
    m.state.open = false;
    run();
    m.repaint();
  };
  m.controls?.(panel);
  if (m.search) drawMenuRow(panel, { label: "Search posts", opens: true, cls: "blyg-reader-search", title: "Search the posts of the blygs you follow", run: pick(m.search) });
  drawMenuRow(panel, { label: "Sources", opens: true, cls: "blyg-reader-sources", title: "The blygs your Studio follows: follow one, rename it, or stop", run: pick(m.sources) });
  if (m.settings) drawMenuRow(panel, { label: "Advanced feed settings", opens: true, cls: "blyg-reader-settings", title: "Open this plugin's settings, at the reader section", run: pick(m.settings) });
}
