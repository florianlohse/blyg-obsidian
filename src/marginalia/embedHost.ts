// The reception footer belongs to the note being read or edited. A transcluded note (`![[Note]]`) and a hover preview are rendered by the same
// machinery, so the footer would otherwise appear at the end of the embedded text (hub 332). These are the containers that mean "not the main note".
export const EMBED_HOST_SELECTOR = ".markdown-embed, .internal-embed, .popover, .hover-popover";

/** Is `el` (or an ancestor) an embed or a preview? A detached element (a post processor runs before it is attached) is not known to be one. */
export function isEmbedHost(el: { closest(selector: string): unknown } | null | undefined): boolean {
  return el != null && el.closest(EMBED_HOST_SELECTOR) != null;
}
