// The digest's table of contents, set like the contents column of a newspaper: the section's name, a dotted leader, and the number of items ("3 items") at the right, muted, where a page
// number would be (the stories' posts and the single posts it holds). The byline stays under the section's heading, not here. A tap scrolls to the section.
// One line per heading the page draws, in the order it draws them, made from the page itself (DigestView.section, DigestPast.box), so the contents cannot differ from the page.
// Counts: Top stories, sections and the catch-all section count POSTS (a story's posts, single posts); Letters, Corrections and Retractions count their rows (one row each), under the same word "items".
// With more than TOC_OPEN_MAX sections it starts collapsed behind one line ("Sections (9)"). Text only (createEl({ text })), never HTML.
import { isUnread, type ReadingPost } from "../studio/reading";

export const TOC_OPEN_MAX = 8;

export interface TocEntry {
  name: string;
  /** How many posts the section holds (the posts of its stories plus its single posts). */
  count: number;
  /** The posts the count is made of, when it counts posts (not Letters and the like): the row then reads "unread/total" from the shared read marks (#396). */
  posts?: readonly ReadingPost[];
}

/** What the Contents says about reading (#396): per row "unread/total" (read marks are shared with the feed, so this follows them) and one line for the whole page. Posts are counted once by id. */
export function progressOf(entries: readonly TocEntry[]): { unread: number; total: number } {
  const seen = new Map<string, ReadingPost>();
  for (const e of entries) for (const p of e.posts ?? []) seen.set(p.remoteId, p);
  return { unread: [...seen.values()].filter(isUnread).length, total: seen.size };
}

export interface TocContinue {
  /** The first unread post in the page's editorial order; null when there is none. */
  next: () => ReadingPost | null;
  /** Opens `p` and turns on "Unread only" (the persistent unread-only navigation of the post view). */
  open: (p: ReadingPost) => void;
}

export function drawToc(into: HTMLElement, entries: readonly TocEntry[], go: (name: string) => void, cont?: TocContinue): void {
  if (entries.length === 0) return;
  const many = entries.length > TOC_OPEN_MAX;
  const box = into.createDiv({ cls: "blyg-toc" });
  let list: HTMLElement;
  let foot: HTMLElement = box; // the progress line and its action go where the contents go: folded away with them
  if (many) {
    const d = box.createEl("details", { cls: "blyg-toc-details" });
    d.createEl("summary", { text: `Contents (${entries.length})`, cls: "blyg-toc-summary blyg-toc-title" });
    list = d.createDiv({ cls: "blyg-toc-list" });
    foot = d;
  } else {
    box.createDiv({ cls: "blyg-toc-title", text: "Contents" });
    list = box.createDiv({ cls: "blyg-toc-list" });
  }
  const counted = entries.some((e) => e.posts !== undefined);
  if (counted) foot.createDiv({ cls: "blyg-toc-legend", text: "Unread / posts" }); // folded away with the rows it explains (it follows the list in the markup; CSS draws it above)
  for (const e of entries) {
    const total = e.posts?.length ?? e.count;
    const unread = e.posts ? e.posts.filter(isUnread).length : null;
    const done = unread === 0 && total > 0;
    const title = unread === null ? `${e.count} ${e.count === 1 ? "post" : "posts"} in ${e.name}` : `${unread} unread of ${total} ${total === 1 ? "post" : "posts"} in ${e.name}`;
    const b = list.createEl("button", { cls: `blyg-daily-link blyg-toc-row blyg-toc-link${done ? " is-done" : ""}`, attr: { title } });
    b.createSpan({ cls: "blyg-toc-name", text: e.name });
    b.createSpan({ cls: "blyg-toc-leader", attr: { "aria-hidden": "true" } });
    b.createSpan({ cls: "blyg-toc-count", text: unread === null ? `${e.count} ${e.count === 1 ? "item" : "items"}` : `${unread}/${total}` });
    b.addEventListener("click", () => go(e.name));
  }
  if (counted) {
    const { unread, total } = progressOf(entries);
    // The section list and the overall progress line fold away together; "Read N unread posts" stays, folded or not, and is gone when nothing is unread.
    foot.createDiv({ cls: "blyg-toc-progress" }).createSpan({ cls: "blyg-toc-progress-text", text: `${total - unread} of ${total} ${total === 1 ? "post" : "posts"} read` });
    const next = unread > 0 ? cont?.next() ?? null : null;
    if (cont && next) {
      const go = box.createDiv({ cls: "blyg-toc-action" }).createEl("button", { cls: "blyg-toc-continue", text: `Read ${unread} unread ${unread === 1 ? "post" : "posts"}`, attr: { title: "Open the first unread post, in the order of the page, and walk only unread posts (Unread only)" } });
      go.addEventListener("click", () => cont.open(next));
    }
  }
}
