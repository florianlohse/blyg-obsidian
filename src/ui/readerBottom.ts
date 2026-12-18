// S15, the reader pane: how far Obsidian's floating bottom bar reaches into the pane. Pure arithmetic, so it is tested without a DOM; `ReaderView.clearBottom()` does the measuring.

/** The part of a rectangle this needs (a DOMRect has them). */
export interface EdgeRect {
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * The padding the pane needs to keep its last line above the bar, or null when there is no bar to clear (the caller then drops the padding).
 * A bar that is not displayed is absent: on a tablet `.mobile-navbar` exists in the DOM but is `display: none`, its rectangle is all zeros, and
 * taken at its word it would "overlap" the whole pane. The same goes for a bar whose top is not below the pane's top: that is not a bar floating over
 * the pane's bottom, and clearing it would leave no room for the feed.
 */
export function bottomClearance(pane: EdgeRect, bar: { rect: EdgeRect; hidden: boolean }): number | null {
  if (bar.hidden || bar.rect.width <= 0 || bar.rect.height <= 0) return null;
  if (bar.rect.top <= pane.top) return null;
  return Math.ceil(Math.max(0, pane.bottom - bar.rect.top));
}

/**
 * Where the bar's visible part starts. On iOS the floating bar is a transparent strip with the pills inside it, and its own box (and its
 * children's boxes) can reach well above what you see: clearing that box left a band of empty pane over the pills. Measure what is painted:
 * the highest descendant narrower than the screen that has a background colour, a blur, a shadow or a large corner radius. Fall back to the box where nothing paints.
 */
export function visibleBarRect(bar: HTMLElement): EdgeRect {
  const own = bar.getBoundingClientRect();
  const view = bar.ownerDocument.defaultView;
  if (!view) return own;
  let top = Infinity;
  for (const el of Array.from(bar.querySelectorAll<HTMLElement>("*"))) {
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24 || r.top < own.top || r.width >= view.innerWidth * 0.95) continue; // a full-width strip is the fade or a wrapper, not a pill
    const cs = view.getComputedStyle(el);
    const bg = cs.backgroundColor;
    const painted = (bg !== "" && bg !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(bg)) || cs.boxShadow !== "none" || (cs.backdropFilter ?? "none") !== "none" || parseFloat(cs.borderTopLeftRadius) >= 12;
    if (painted && r.top < top) top = r.top;
  }
  return Number.isFinite(top) ? { top, bottom: own.bottom, width: own.width, height: own.height } : own;
}
