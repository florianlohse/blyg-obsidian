// #261: search the posts of the blygs you follow, from the Reader. The Studio's own search (`GET /search`, `source=imported`) finds them; a hit opens the post the
// Reader already holds, or, for an older one, the post as the Studio holds it (`GET /imports/{sub}/{id}`). Every dependency is injected (tests/app/readerSearchLookup.test.ts).
import { readReadingPost, type ReadingPost } from "../studio/reading";
import type { StudioHit } from "../studio/types";
import { cleanPreview } from "../studio/recentPicks";
import type { ReaderStudio } from "./readerService";

/** One row of the search window. */
export interface PostHit {
  id: string;
  subscriptionId: string;
  /** The first line: the opening of the post. */
  title: string;
  /** The second line: the blyg, and what kind of post. */
  detail: string;
  version: number;
  kind: StudioHit["kind"];
  sourceTitle: string;
}

export type FoundPosts = { ok: true; hits: PostHit[] } | { ok: false; message: string };

/** The Reader's search: for the words typed (an empty text asks for nothing). */
export interface PostSearchHost {
  searchPosts(query: string): Promise<FoundPosts>;
  /** The post a hit names, as the Reader opens it; null when the Studio no longer has it. */
  postOfHit(hit: PostHit, held: readonly ReadingPost[]): Promise<ReadingPost | null>;
}

export const MIN_QUERY = 2;

export function hitOf(h: StudioHit): PostHit | null {
  if (h.source !== "imported" || h.subscriptionId === null) return null;
  const text = cleanPreview(h.excerpt !== "" ? h.excerpt : h.label);
  return { id: h.id, subscriptionId: h.subscriptionId, title: text === "" ? "(no text)" : text, detail: `${h.sourceTitle ?? "Another blyg"} · ${h.kind}`, version: h.version, kind: h.kind, sourceTitle: h.sourceTitle ?? "" };
}

export function createPostSearch(deps: { build: () => ReaderStudio }): PostSearchHost {
  return {
    searchPosts: async (query) => {
      const q = query.trim();
      if (q.length < MIN_QUERY) return { ok: true, hits: [] };
      const built = deps.build();
      if (!built.ok) return { ok: false, message: built.message };
      try {
        const got = await built.studio.client.search({ q, source: "imported", limit: 25 });
        if (got.kind === "forbidden") return { ok: false, message: "Your token cannot search. It needs the permission “owner:read”." };
        if (got.kind !== "ok") return { ok: false, message: "message" in got ? got.message : "The search did not work." };
        return { ok: true, hits: got.value.items.flatMap((h) => hitOf(h) ?? []) };
      } catch {
        return { ok: false, message: "The Studio could not be reached." };
      }
    },
    postOfHit: async (hit, held) => {
      const have = held.find((p) => p.subscriptionId === hit.subscriptionId && p.remoteId === hit.id);
      if (have) return have;
      const built = deps.build();
      if (!built.ok) return null;
      try {
        const got = await built.studio.client.getImported(hit.subscriptionId, hit.id);
        if (got.kind !== "ok") return null;
        return readReadingPost({ subscriptionId: hit.subscriptionId, subscriptionTitle: hit.sourceTitle, remoteId: hit.id, kind: got.value.kind, withdrawn: got.value.state === "tombstone", version: got.value.version, readVersion: null, contentHtml: got.value.contentHtml, contentMd: got.value.contentMd ?? "" });
      } catch {
        return null;
      }
    },
  };
}
