// The open post's header, as slots that exist from the first paint. Every element that is filled in later (the saved mark, the reading time, the replies chip, the Studio's "has not fetched this post"
// note, the follow note, the status line) has its container here before any asynchronous answer is in; later steps fill these same elements, so nothing above the post's text changes height
// and the Previous / Next row does not move. The room each slot keeps is CSS in em and line-height units (styles.css, "stable post header"), never a pixel height.
// Kept out of ReaderView.ts (its size is capped).
export interface PostHeaderSlots {
  /** Row 1: the way out, Skip read and the counter. */
  top: HTMLElement;
  /** The two-line small print: the blyg's name, and under it `rest`. */
  meta: HTMLElement;
  name: HTMLElement;
  sep: HTMLElement;
  /** The second small-print line: the saved mark, reading time, when, the replies chip. */
  rest: HTMLElement;
  /** Row 2, right above the text: read mark, Save, Reply, Previous / Next. */
  thumb: HTMLElement;
  /** What Reply will quote while a passage is selected. */
  hint: HTMLElement;
  /** The "Studio has not fetched this post" note. Reserved (`is-reserved`) while the answer of the Studio is still on its way. */
  fetch: HTMLElement;
  /** The "this blyg is not followed" line. */
  follow: HTMLElement;
  /** The status line; it keeps its line while quiet. */
  status: HTMLElement;
}

/** Create the slots in their final order. `reserveFetch`: the post may turn out not to be held by the Studio and that is not yet known. */
export function drawHeaderSlots(h: HTMLElement, o: { reserveFetch: boolean; status: string }): PostHeaderSlots {
  const top = h.createDiv({ cls: "blyg-reader-bar blyg-reader-bar-main" });
  const meta = h.createDiv({ cls: "blyg-reader-meta blyg-reader-postmeta" });
  const name = meta.createSpan({ cls: "blyg-reader-postblyg" });
  const sep = meta.createSpan({ cls: "blyg-reader-postsep", text: "·" });
  const rest = meta.createSpan({ cls: "blyg-reader-postrest" });
  const thumb = h.createDiv({ cls: "blyg-reader-bar blyg-reader-bar-thumb" });
  const hint = h.createDiv({ cls: "blyg-reader-replyhint" });
  const fetch = h.createDiv({ cls: `blyg-reader-fetchslot${o.reserveFetch ? " is-reserved" : ""}` });
  const follow = h.createDiv({ cls: "blyg-reader-followslot" });
  const status = h.createDiv({ cls: "blyg-reader-status", text: o.status });
  return { top, meta, name, sep, rest, thumb, hint, fetch, follow, status };
}

/**
 * Whether the post may get the "has not fetched" note after the first paint: it belongs to a blyg the Studio reads, is not withdrawn and did not come from the feed (only those are asked, `checkFetched`).
 * The answer arrives later and is not recorded when it is "yes, held", so the room is kept for such a post throughout.
 */
export const fetchPending = (o: { subscriptionId: string; withdrawn: boolean; inFeed: boolean }): boolean => o.subscriptionId !== "" && !o.withdrawn && !o.inFeed;
