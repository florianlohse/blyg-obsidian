// The pictures of a post, for the Daily's thumbnails (nothing is requested here). The post's HTML is read by the reader's own rewriter (ui/defang.ts), which writes every
// image it allows as a strict `<img src="…" alt="…"` and names the rest in words; so the same rule decides what is a picture here and in the reader (http(s) only, an address
// relative to the post resolved against the post's own page), and only what that rewriter wrote is read back. Pure: no element is built, so no request is made.
import type { ReadingPost } from "../studio/reading";
import { decode, rewriteImages } from "../ui/defang";

export interface Photo {
  /** An absolute http(s) address. */
  src: string;
  /** The author's alt text ("" when there is none). */
  alt: string;
  host: string;
  /** From the owner's own Studio: the reader loads these without a tap, whatever the setting. */
  trusted: boolean;
}

/** The most pictures read from one post (a post of a hundred images is not a hundred thumbnails). */
export const MAX_PHOTOS = 12;
const WRITTEN = /<img src="([^"]*)" alt="([^"]*)"/g;
const memo = new WeakMap<ReadingPost, { origin: string | null; photos: Photo[] }>();

/** The pictures of a post in reading order, without repeats; none for a post the reader would not draw. `trustedOrigin`: the owner's Studio (its images are `trusted`). */
export function photosOf(post: ReadingPost, trustedOrigin: string | null): Photo[] {
  const hit = memo.get(post);
  if (hit && hit.origin === trustedOrigin) return hit.photos;
  const photos: Photo[] = [];
  if (post.contentHtml.includes("<") && /<img\b/i.test(post.contentHtml)) {
    const r = rewriteImages(post.contentHtml, { trustedOrigin, mode: "always", baseUrl: post.sourceUrl ?? post.origin });
    if (r.text !== null) {
      const seen = new Set<string>();
      for (const m of r.text.matchAll(WRITTEN)) {
        const src = decode(m[1] ?? "");
        let host: string;
        try {
          host = new URL(src).host;
        } catch {
          continue;
        }
        if (seen.has(src)) continue;
        seen.add(src);
        photos.push({ src, alt: decode(m[2] ?? "").trim(), host, trusted: trustedOrigin !== null && src.startsWith(trustedOrigin) });
        if (photos.length >= MAX_PHOTOS) break;
      }
    }
  }
  memo.set(post, { origin: trustedOrigin, photos });
  return photos;
}
