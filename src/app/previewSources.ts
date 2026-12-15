// #217: from a quote's preview in a note, open the quoted post's source online (its own page) or in the Reader. Both come from the posts the Reader already holds, so
// no request is made and no stranger's text is stored; a post the Reader does not hold has no Reader destination, and one without a page has no online one. The
// preview then shows the button off, with the reason as its title.
import type { ReadingPost } from "../studio/reading";

export interface PreviewSources {
  /** What can be opened for this item: its public page, and whether the Reader holds it. */
  sourceOf(id: string): Promise<{ url: string | null; inReader: boolean }>;
  openWeb(url: string): void;
  openInReader(id: string): Promise<boolean>;
}

/** Only an http(s) page is opened from here. */
export const pageOf = (post: ReadingPost | null): string | null => (post?.sourceUrl && /^https?:\/\//i.test(post.sourceUrl) ? post.sourceUrl : null);

export function previewSourceDeps(env: { known: (id: string) => Promise<ReadingPost | null>; showPost: (post: ReadingPost) => Promise<boolean> }): PreviewSources {
  return {
    sourceOf: async (id) => {
      const post = await env.known(id);
      return { url: pageOf(post), inReader: post !== null };
    },
    openWeb: (url) => void window.open(url, "_blank"),
    openInReader: async (id) => {
      const post = await env.known(id);
      return post ? env.showPost(post) : false;
    },
  };
}
