// The Daily's hamburger menu (#449): immediate reader controls only (Digest time, Show what the digest sent, Copy a report, Advanced reader settings) and a billing line. Write automatically and the Story rules live in the plugin's settings, not here; Show what the digest sent and Advanced reader settings open
// something; "Digest billing this month" only tells. Drawing only; what each row does is handed in. Text only.
import type { PageFacts } from "../digest/report";
import { drawMenuRow, fillMenuRow } from "./menuRow";

export interface DigestMenu {
  /** The edition start time, "HH:MM". */
  time(): string;
  /** Ask for a new time (a small window); `done` is called after one was saved. */
  pickTime(done: () => void): void;
  /** #364, dormant (#449): how Stories are decided. The menu no longer offers it and the host does not provide it, so the Daily always uses v1. */
  storyRules?: () => "v1" | "v2";
  /** Absent: no "Show what the digest sent" row. */
  showSent?: () => void;
  /** Absent: no "Copy a report" row. Given what the page holds; the host adds what only it knows and shows the text to copy. */
  report?: (page: PageFacts) => void;
  /** Absent: no Settings row. */
  settings?: () => void;
  /** The estimated cost of the AI writes this month, all devices (dollars); null: unreadable. Absent: no billing row. */
  monthCost?: () => Promise<number | null>;
}

/** "$0.31": dollars, two decimals. */
export const money = (n: number): string => `$${n.toFixed(2)}`;

const BILLING = "Digest billing this month";

/** The rows, in `panel`. `fold`: close the menu (a row that opens something); `repaint`: draw the rows again. */
export function drawDigestMenu(panel: HTMLElement, m: DigestMenu, o: { fold: () => void; repaint: () => void; page?: () => PageFacts }): void {
  drawMenuRow(panel, { label: "Digest time", value: m.time(), opens: true, cls: "blyg-menu-time", title: "When a new edition of the Daily starts. A change applies from the next edition; the current one stays as it is.", run: () => m.pickTime(o.repaint) });
  if (m.showSent) {
    const show = m.showSent;
    drawMenuRow(panel, { label: "Show what the digest sent", opens: true, cls: "blyg-menu-sent", title: "The requests the digest made to your AI model", run: () => (o.fold(), show()) });
  }
  if (m.report && o.page) {
    const report = m.report;
    const page = o.page;
    drawMenuRow(panel, { label: "Copy a report", opens: true, cls: "blyg-menu-report", title: "What the digest knows and shows, as text to paste when something looks wrong (counts and ids, no post text)", run: () => {
      const facts = page(); // read before the menu folds: folding repaints the page, which must not hide an unpainted change from the report
      o.fold();
      report(facts);
    } });
  }
  if (m.settings) {
    const open = m.settings;
    drawMenuRow(panel, { label: "Advanced reader settings", opens: true, cls: "blyg-menu-settings", title: "Open the Daily digest section of this plugin's settings", run: () => (o.fold(), open()) });
  }
  if (m.monthCost) {
    // A line that only tells. The figure is read when the menu is drawn; unreadable or not yet known: no value (never a wrong one).
    const row = drawMenuRow(panel, { label: BILLING, cls: "blyg-menu-billing", title: "The estimated cost of the digest's AI writes this month, all your devices" });
    void m.monthCost().then(
      (n) => {
        if (n !== null && row.isConnected !== false) fillMenuRow(row, { label: BILLING, value: money(n) });
      },
      () => undefined,
    );
  }
}
