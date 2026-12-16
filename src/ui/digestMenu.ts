// The Daily's hamburger menu: Menu 1 rows (ui/menuRow.ts) and a billing line. Only the immediate reader controls are here (#449): Digest time is changed here; Show what the digest sent, Copy a report and
// Advanced reader settings open something (Write automatically and the rest live in the plugin's settings); "Digest billing this month" only tells. Drawing only; what each row does is handed in. Text only.
import type { PageFacts } from "../digest/report";
import { drawMenuRow, fillMenuRow } from "./menuRow";
import type { NotePost, NoteStory } from "../digest/linksNote";

/** What the page shows that can be saved as links: the edition's day, its stories with their headlines, and the single posts. */
export interface LinksPage {
  day: number;
  stories: NoteStory[];
  singles: NotePost[];
}

export interface DigestMenu {
  /** The edition start time, "HH:MM". */
  time(): string;
  /** Ask for a new time (a small window); `done` is called after one was saved. */
  pickTime(done: () => void): void;
  /** #364: how Stories are decided, "v1" (current) or "v2" (new rules). Not offered in the menu any more (#449): the Daily is v1; a stored "v2" is never applied (features/register.ts). */
  storyRules?: () => "v1" | "v2";
  /** Absent: no "Show what the digest sent" row. */
  showSent?: () => void;
  /** Absent: no "Copy a report" row. Given what the page holds; the host adds what only it knows and shows the text to copy. */
  report?: (page: PageFacts) => void;
  /** #254: Absent: no "Save headlines and links to a note" row. Given what the page shows (today's edition only); the host makes the note. */
  saveLinks?: (page: LinksPage) => void;
  /** Absent: no Settings row. */
  settings?: () => void;
  /** The estimated cost of the AI writes this month, all devices (dollars); null: unreadable. Absent: no billing row. */
  monthCost?: () => Promise<number | null>;
}

/** "$0.31": dollars, two decimals. */
export const money = (n: number): string => `$${n.toFixed(2)}`;

const BILLING = "Digest billing this month";

/** The rows, in `panel`. `fold`: close the menu (a row that opens something); `repaint`: draw the rows again. */
export function drawDigestMenu(panel: HTMLElement, m: DigestMenu, o: { fold: () => void; repaint: () => void; page?: () => PageFacts; links?: () => LinksPage | null; refreshEdition?: () => void; sources?: () => void }): void {
  drawMenuRow(panel, { label: "Digest time", value: m.time(), opens: true, cls: "blyg-menu-time", title: "When a new edition of the Daily starts", run: () => m.pickTime(o.repaint) });
  if (o.refreshEdition) {
    // #242: today's edition again, never a second one: fetch what is new, then sort it again. The page offers it only for today's edition with the AI layer on; the write asks first (estimate, Send).
    const again = o.refreshEdition;
    drawMenuRow(panel, { label: "Refresh and re-sort this edition", opens: true, cls: "blyg-menu-refresh-edition", title: "Fetch new posts, then sort today's edition into sections again. Same edition, no second one. The AI write shows its estimate first and waits for Send", run: () => (o.fold(), again()) });
  }
  if (o.sources) {
    const open = o.sources;
    drawMenuRow(panel, { label: "Sources", opens: true, cls: "blyg-menu-sources", title: "Choose which sources this edition shows. Nobody is unfollowed", run: () => (o.fold(), open()) });
  }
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
  if (m.saveLinks && o.links) {
    const save = m.saveLinks;
    const links = o.links;
    drawMenuRow(panel, { label: "Save headlines and links to a note", opens: true, cls: "blyg-menu-savelinks", title: "Make a note with today's headlines and a link to each post (not their texts). Nothing is saved until you tap this", run: () => {
      const page = links();
      o.fold();
      if (page) save(page);
    } });
  }
  if (m.settings) {
    const open = m.settings;
    drawMenuRow(panel, { label: "Advanced reader settings", opens: true, cls: "blyg-menu-settings", title: "Open this plugin's settings, at the Daily section: Write automatically, the AI model and more", run: () => (o.fold(), open()) });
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
