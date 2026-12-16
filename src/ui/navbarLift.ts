// Obsidian's floating bar on a phone must never cover a bottom bar of the reader. The pane clears it by its own padding, which is measured at layout changes
// and can be stale (a pane that was hidden while it was measured); the bar checks for itself and lifts itself by the overlap, so a tap always lands on it.
/** The bar lifts itself above the mobile navbar by this much (measured at show time); `styles.css` reads it as the bottom margin, 0 when unset. */
const LIFT_VAR = "--blyg-dock-lift";

export function liftAboveNavbar(root: HTMLElement, el: HTMLElement): void {
  // Reset before measuring, so the rectangle is the bar's natural place; the lift is a CSS variable that `styles.css` turns into the bottom margin.
  el.style.removeProperty(LIFT_VAR);
  const bar = root.ownerDocument.querySelector<HTMLElement>(".mobile-navbar");
  if (!bar || bar.offsetParent === null) return;
  const b = bar.getBoundingClientRect();
  const d = el.getBoundingClientRect();
  if (b.width <= 0 || b.height <= 0 || d.bottom <= b.top || d.top >= b.bottom) return;
  el.setCssProps({ [LIFT_VAR]: `${Math.ceil(d.bottom - b.top)}px` });
}
