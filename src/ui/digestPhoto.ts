// One thumbnail of the Daily (board B of the image mockups, 2026-12-05), drawn for a story only (a single post or a post inside a group gets `drawImageMark`, a small
// indicator, so the Daily stays text-heavy): a small framed picture, grayscale with halftone dots in the stylesheet only (the picture itself is untouched,
// and the reader shows it in colour). `mode` is the setting "Images in the Daily": "always" loads the picture as the row is drawn (natively lazy, so only rows near the screen are
// fetched); "click" draws a placeholder that loads that one picture when tapped (a picture from the owner's own Studio loads either way, as in the reader). Pictures are loaded without a
// referrer. Nothing here reads post markup: the addresses come from digest/photos.ts, which takes them from the reader's rewriter.
import { setIcon } from "obsidian";
import type { Photo } from "../digest/photos";
import type { ImageMode } from "./defang";

export type PhotoSize = "lead";
/** Below this many pixels on a side a loaded picture is taken for a tracking pixel or a spacer and its frame is removed. */
export const MIN_SIDE = 40;

/** What the Daily needs of the settings: how pictures load, and the owner's Studio origin (null when none). */
export interface PhotoSource {
  mode(): ImageMode;
  origin(): string | null;
}

export interface PhotoCounts {
  loading: number;
  waiting: number;
}

/** Draws the thumbnail of `photos[0]` into `into` (`photos.length - 1` more are the "+N" badge); returns the frame, or null when there is no picture. */
export function drawPhoto(into: HTMLElement, photos: readonly Photo[], size: PhotoSize, mode: ImageMode, counts?: PhotoCounts): HTMLElement | null {
  const first = photos[0];
  if (!first) return null;
  const box = into.createDiv({ cls: `blyg-photo blyg-photo-${size}` });
  const badge = (): void => void (photos.length > 1 && box.createSpan({ cls: "blyg-photo-count", text: `+${photos.length - 1}` }));
  const show = (): void => {
    box.empty();
    box.removeClass?.("is-waiting");
    const img = box.createEl("img", { attr: { src: first.src, alt: first.alt, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" } });
    img.addEventListener("error", () => {
      box.empty();
      box.addClass("is-failed");
      box.setAttr?.("title", "Photo not available");
      setIcon(box, "image-off");
    });
    img.addEventListener("load", () => {
      if (img.naturalWidth < MIN_SIDE || img.naturalHeight < MIN_SIDE) box.remove();
    });
    badge();
  };
  if (mode === "always" || first.trusted) {
    if (counts) counts.loading++;
    show();
    return box;
  }
  if (counts) counts.waiting++;
  box.addClass("is-waiting");
  const btn = box.createEl("button", { cls: "blyg-photo-load", attr: { "aria-label": `Load photo (${first.host})`, title: `Load photo (${first.host})` } });
  setIcon(btn, "image");
  btn.addEventListener("click", (e?: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    show();
  });
  badge();
  return box;
}

/** The indicator of a single post or a group's post that carries pictures: a small image icon, and the number when there is more than one. No picture is drawn and nothing is requested. */
export function drawImageMark(into: HTMLElement, count: number): HTMLElement | null {
  if (count < 1) return null;
  const label = count === 1 ? "1 image" : `${count} images`;
  const mark = into.createSpan({ cls: "blyg-image-mark", attr: { "aria-label": label, title: label } });
  setIcon(mark.createSpan({ cls: "blyg-image-mark-icon" }), "image");
  if (count > 1) mark.createSpan({ cls: "blyg-image-mark-count", text: String(count) });
  return mark;
}
