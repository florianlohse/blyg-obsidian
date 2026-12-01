// A story's "+N new posts" marker. `newIds` are the members that are new (for a story with saved text: first seen after the text, see digest/newMembers.ts); the marker counts only those that
// are still unread, and is painted again with the read marks: reading one lowers it, the last one removes it, marking unread again restores it.
import { isUnread, type ReadingPost } from "../studio/reading";

export const newLabel = (n: number): string => (n === 0 ? "" : ` +${n} ${n === 1 ? "new post" : "new posts"}`);

export function drawNewMarker(meta: HTMLElement, members: readonly ReadingPost[], newIds: ReadonlySet<string>, painters: Array<() => void>): void {
  if (newIds.size === 0) return;
  const span = meta.createSpan({ cls: "blyg-story-updated", text: "" });
  const paint = (): void => {
    span.textContent = newLabel(members.filter((p) => newIds.has(p.remoteId) && isUnread(p)).length);
  };
  paint();
  painters.push(paint);
}
