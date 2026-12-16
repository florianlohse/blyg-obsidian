// What the reader tracks of a selection for "Send passage to note" (the command keeps the last selected passage for a while). Since #503 it draws nothing.
import type { ReadingPost } from "../studio/reading";

export interface DockPort {
  /** The open post, or null. */
  post(): ReadingPost | null;
  /** A selection was seen: kept by the caller for the command. */
  seen(post: ReadingPost, selection: string): void;
}

/** What is selected inside the open post's own text (not in the header or the replies); "" when nothing. */
export function selectionInPostBody(root: HTMLElement): string {
  const sel = root.ownerDocument.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
  const surface = root.querySelector(".blyg-reader-surface .blyg-reader-body");
  if (!surface || !surface.contains(sel.getRangeAt(0).commonAncestorContainer)) return "";
  return sel.toString();
}

/**
 * Follows the selection of the open post for the command "Send selected passage": it keeps the last passage seen. It draws nothing since #503: Reply is the
 * large button at the foot (replyDock.ts) and "Send to note" the grey link in the post's header, both selection-aware.
 */
export class PassageDock {
  constructor(private readonly root: HTMLElement, private readonly port: DockPort) {}

  /** Call on every `selectionchange` of the reader's document. */
  update(): void {
    const post = this.port.post();
    const text = post ? selectionInPostBody(this.root) : "";
    if (post && text.trim() !== "") this.port.seen(post, text);
  }
}
