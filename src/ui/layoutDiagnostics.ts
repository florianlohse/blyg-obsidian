// A readout of the numbers behind the open post's bottom edge on a phone: "Blyg: show layout numbers" puts them in a notice that stays until it is tapped,
// so one screenshot says where the pane ends, where Obsidian's floating bar is and which element or rule makes the gap between them. Nothing is sent or stored.
import { Notice } from "obsidian";
import { visibleBarRect } from "./readerBottom";

const px = (n: number): string => `${Math.round(n)}`;
const R = (e: Element | null): string => {
  if (!e) return "none";
  const r = e.getBoundingClientRect();
  return `${px(r.top)}..${px(r.bottom)} x${px(r.width)}`;
};
const nameOf = (e: Element): string => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;

/** The numbers, one per line, for a screenshot. */
export function layoutReport(doc: Document): string {
  const win = doc.defaultView;
  if (!win) return "no window";
  const cs = (e: Element) => win.getComputedStyle(e);
  const body = doc.body;
  const probe = doc.createElement("div");
  probe.addClass("blyg-layout-probe");
  body.appendChild(probe);
  const safe = cs(probe).paddingBottom;
  probe.remove();
  const view = doc.querySelector<HTMLElement>(".view-content.blyg-reader");
  const dock = doc.querySelector<HTMLElement>(".blyg-reply-dock");
  const bars = Array.from(doc.querySelectorAll<HTMLElement>(".mobile-navbar"));
  const out: string[] = [];
  out.push(`window ${win.innerWidth}x${win.innerHeight}, visual ${px(win.visualViewport?.height ?? 0)} top ${px(win.visualViewport?.offsetTop ?? 0)}, safe bottom ${safe}`);
  out.push(`body: ${Array.from(body.classList).filter((c) => /^(is-|emulate|auto-|theme-)/.test(c)).join(" ")}`);
  const bv = cs(body);
  out.push(`vars: navbar-height ${bv.getPropertyValue("--navbar-height").trim()}, offset ${bv.getPropertyValue("--navbar-bottom-offset").trim()}, view-bottom ${bv.getPropertyValue("--view-bottom-spacing").trim()}, keyboard ${bv.getPropertyValue("--keyboard-height").trim()}`);
  out.push(`navbars: ${bars.length}`);
  for (const [n, b] of bars.entries()) {
    const s = cs(b);
    out.push(`  #${n} ${R(b)} ${s.display} ${s.position} op ${s.opacity} tf ${s.transform === "none" ? "-" : "yes"} mb ${s.marginBottom} kids ${b.children.length} visible-top ${px(visibleBarRect(b).top)}`);
  }
  if (view) {
    const v = cs(view);
    out.push(`pane ${R(view)} pad-bottom ${v.paddingBottom} clear ${view.style.getPropertyValue("--blyg-bottom-clear") || "-"}`);
    let up: HTMLElement | null = view.parentElement;
    for (let i = 0; up && up !== body && i < 5; i += 1, up = up.parentElement) {
      const u = cs(up);
      out.push(`  up ${nameOf(up)} ${R(up)} pb ${u.paddingBottom} mb ${u.marginBottom}`);
    }
  } else out.push("no reader pane open");
  if (dock) {
    const d = cs(dock);
    out.push(`dock ${R(dock)} mb ${d.marginBottom} pb ${d.paddingBottom} lift ${dock.style.getPropertyValue("--blyg-dock-lift") || "-"}`);
    const below = dock.getBoundingClientRect().bottom + 8;
    for (const x of [win.innerWidth * 0.15, win.innerWidth * 0.5, win.innerWidth * 0.9]) {
      out.push(`  at y${px(below)} x${px(x)}: ${doc.elementsFromPoint(x, below).slice(0, 4).map(nameOf).join(" < ")}`);
    }
    const lowest: string[] = [];
    for (const e of Array.from(doc.querySelectorAll<HTMLElement>("body *"))) {
      if (view?.contains(e) || e.closest(".notice-container")) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 24 || r.height < 24 || r.bottom <= dock.getBoundingClientRect().bottom) continue;
      const s = cs(e);
      if (s.position !== "fixed" && s.position !== "absolute" && s.position !== "sticky") continue;
      lowest.push(`${nameOf(e)} ${R(e)}`);
      if (lowest.length >= 8) break;
    }
    out.push(`below the dock: ${lowest.join(" | ") || "nothing positioned"}`);
  }
  return out.join("\n");
}

/** The command's body: the numbers in a notice that stays until it is tapped. */
export function showLayoutNumbers(): void {
  const n = new Notice("", 0);
  n.messageEl.addClass("blyg-layout-notice");
  n.messageEl.setText(layoutReport(activeDocument));
}
