// The reader's one-off questions to the Studio (is this post imported, fetch this blyg, who wrote that mention, what are my items, open a quoted item, own post and excerpt).
// Moved out of readerHost() in main.ts unchanged in behaviour; every dependency is injected, so each is tested with a fake Studio (tests/app/readerLookups.test.ts).
import type { InboundMention, ReadingPost } from "../studio/reading";
import type { StudioListedItem } from "../studio/types";
import type { ReaderHost } from "../ui/ReaderView";
import { excerptOf } from "../ui/readerExcerpt";
import { postFromPeek, postOfMention } from "../ui/readerMentions";
import { ownPostOfItem } from "../ui/readerOwnPost";
import type { ReaderStudio } from "./readerService";
import { createPostSearch } from "./readerSearchLookup";
import { createPostHoppers } from "./postHoppers";
import { createPostVersions } from "./postVersions";
import { createContactBook } from "./contactBook";

export interface ReaderLookupDeps {
  /** A fresh Studio client for the settings as they are now, or why there is none. */
  build: () => ReaderStudio;
  now: () => number;
  /** Opens a web address (the quoted item's page). */
  openWeb: (url: string) => void;
}

export type ReaderLookups = Pick<ReaderHost, "searchPosts" | "postOfHit" | "postHoppers" | "postVersions" | "contactBook" | "isImported" | "resyncBlyg" | "mentionPost" | "myItems" | "openQuotedItem" | "ownPost" | "ownExcerpt">;

const PLAIN = (md: string): string => `<p>${md.replace(/[<>&]/g, " ")}</p>`;

export function createReaderLookups(deps: ReaderLookupDeps): ReaderLookups {
  /** The owner's items, kept for the session: only Refresh reads them again. */
  let mine: { at: number; items: StudioListedItem[] } | null = null;
  return {
    ...createPostSearch(deps),
    ...createPostHoppers(deps),
    ...createPostVersions(deps),
    ...createContactBook(deps),
    isImported: async (post: ReadingPost) => {
      if (post.subscriptionId === "") return false;
      const built = deps.build();
      if (!built.ok) return null;
      try {
        const got = await built.studio.client.getImported(post.subscriptionId, post.remoteId);
        if (got.kind === "ok") return true;
        return got.kind === "not-found" ? false : null;
      } catch {
        return null;
      }
    },
    resyncBlyg: async (post: ReadingPost) => {
      const built = deps.build();
      if (!built.ok) return { ok: false, message: built.message };
      try {
        const done = await built.studio.client.resyncSubscription(post.subscriptionId);
        if (done.kind === "ok") return { ok: true };
        if (done.kind === "forbidden") return { ok: false, message: "Your token cannot ask the Studio to fetch a blyg. It needs the permission “owner:manage”: make a new token with every permission." };
        return { ok: false, message: "message" in done ? done.message : "The Studio could not be asked to fetch this blyg." };
      } catch {
        return { ok: false, message: "The Studio could not be reached." };
      }
    },
    mentionPost: async (m: InboundMention, posts: ReadingPost[]) => {
      const known = postOfMention(posts, m);
      if (known) return known;
      if (!m.sourceOrigin || !m.sourceId) return null;
      const built = deps.build();
      if (!built.ok) return null;
      const got = await built.studio.client.peekItem(m.sourceOrigin, m.sourceId);
      return got.kind === "ok" ? postFromPeek(m, got.value) : null;
    },
    myItems: async (mode) => {
      if (mode !== "fresh" && mine) return mine.items;
      if (mode === "cached") return [];
      const built = deps.build();
      if (!built.ok) return [];
      const got = await built.studio.client.listItems();
      const items = got.kind === "ok" ? got.value.items : [];
      if (got.kind === "ok") mine = { at: deps.now(), items };
      return items;
    },
    openQuotedItem: async (origin, itemId) => {
      const built = deps.build();
      if (!built.ok) return false;
      const got = await built.studio.client.peekItem(origin, itemId);
      if (got.kind !== "ok" || !/^https?:\/\//i.test(got.value.url)) return false;
      deps.openWeb(got.value.url);
      return true;
    },
    ownPost: async (itemId) => {
      const built = deps.build();
      const got = built.ok ? await built.studio.client.getItem(itemId) : null;
      return got?.kind === "ok" ? ownPostOfItem(got.value) : null;
    },
    ownExcerpt: async (itemId) => {
      // The owner's items were listed already (the reader asks for them when it opens), working copy included: no request per mention.
      const listed = mine?.items.find((i) => i.id === itemId);
      if (listed && listed.contentMd.trim() !== "") return excerptOf(PLAIN(listed.contentMd), 90) || null;
      const built = deps.build();
      if (!built.ok) return null;
      const got = await built.studio.client.getItem(itemId);
      if (got.kind !== "ok") return null;
      const text = got.value.published?.contentHtml ? excerptOf(got.value.published.contentHtml, 90) : excerptOf(PLAIN(got.value.contentMd), 90);
      return text || null;
    },
  };
}
