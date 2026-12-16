// Reader sync phase 4 (D1): a post the edition names and this device does not hold is fetched from the Studio BY ID (`GET /imports/{sub}/{id}`), one request per post, six at a time, a bounded
// number per open. The Studio is the source of truth and keeps imported posts until the blyg is unfollowed; this device keeps only a cache. No Studio change is needed (checked against 0.80).
// The answer of that endpoint has everything a reading row has except the read mark and the blyg's name, which come from the subscription (asked once per blyg). A fetched post's read mark is
// unknown, so it shows as unread (a safe default: marking it read is one tap); it is never shown as read by guess. A batch read (`POST /read-batch`) may be added later behind a capability check.
// Pure of Obsidian: the Studio and the clock are injected (tests/app/readerMissing.test.ts).
import type { ReadingPost } from "../studio/reading";
import { postFromImported } from "../studio/importedPost";
import type { ReaderStudio } from "./readerService";

/** How many requests are in flight at once. */
export const MISSING_PARALLEL = 6;
/** The most posts one open asks for; the rest wait for the next open (counted as `deferred`). */
export const MISSING_PER_OPEN = 60;
/** No new request is started after an open has spent this long; the ones running finish. */
export const MISSING_BUDGET_MS = 8000;
/** A post the Studio did not have, or that could not be reached, is asked for again only after this long (the page is redrawn often). */
export const MISSING_RETRY_MS = 5 * 60_000;

export interface MissingRef {
  /** The post's id (`remoteId`). */
  id: string;
  /** The subscription it is imported under. */
  sub: string;
}

/** Why a post could not be had, in the words the page uses (`why`): the states Studio itself can be in, and the one the device can be in. */
export type MissingWhy = "not-imported" | "unfollowed" | "offline" | "refused" | "deferred";
export interface Unresolved extends MissingRef {
  why: MissingWhy;
}

export interface MissingResult {
  /** The posts fetched now (or earlier in this session). */
  posts: ReadingPost[];
  unresolved: Unresolved[];
}

/** What the report says (`R-missing`): counts, the last open's. */
export interface MissingFacts {
  named: number;
  fetched: number;
  unresolved: number;
  /** Of `unresolved`, by reason. */
  why: Partial<Record<MissingWhy, number>>;
  /** Requests sent by that open (posts and blygs). */
  requests: number;
}

export interface MissingFetcher {
  fetch(refs: readonly MissingRef[]): Promise<MissingResult>;
  facts(): MissingFacts | null;
}

export const missingNote = (u: readonly Unresolved[]): string | null => {
  const n = (w: MissingWhy): number => u.filter((x) => x.why === w).length;
  const parts = [
    n("offline") > 0 ? `${n("offline")} ${n("offline") === 1 ? "post needs" : "posts need"} a connection to be shown` : "",
    n("not-imported") > 0 ? `${n("not-imported")} ${n("not-imported") === 1 ? "post is" : "posts are"} not in your Studio yet (the blyg was not fetched yet)` : "",
    n("unfollowed") > 0 ? `${n("unfollowed")} ${n("unfollowed") === 1 ? "post belongs" : "posts belong"} to a blyg you no longer follow` : "",
    n("refused") > 0 ? `${n("refused")} ${n("refused") === 1 ? "post" : "posts"} could not be read (the Studio refused)` : "",
  ].filter(Boolean);
  return parts.length === 0 ? null : `${parts.join("; ")}.`;
};

export function createMissingFetcher(deps: { build: () => ReaderStudio; now: () => number }): MissingFetcher {
  const got = new Map<string, ReadingPost>();
  /** What was tried and not had, with when. */
  const lost = new Map<string, { why: MissingWhy; at: number }>();
  const subs = new Map<string, Promise<{ title: string; origin: string | null } | "gone" | "error">>();
  let last: MissingFacts | null = null;
  const keyOf = (r: MissingRef): string => `${r.sub}/${r.id}`;

  return {
    facts: () => last,
    async fetch(refs) {
      const built = deps.build();
      const start = deps.now();
      const todo: MissingRef[] = [];
      const posts: ReadingPost[] = [];
      const unresolved: Unresolved[] = [];
      const seen = new Set<string>();
      for (const r of refs) {
        const k = keyOf(r);
        if (seen.has(k)) continue;
        seen.add(k);
        const have = got.get(k);
        if (have) posts.push(have);
        else {
          const l = lost.get(k);
          if (l && start - l.at < MISSING_RETRY_MS) unresolved.push({ ...r, why: l.why });
          else todo.push(r);
        }
      }
      let requests = 0;
      const batch = todo.slice(0, MISSING_PER_OPEN);
      for (const r of todo.slice(MISSING_PER_OPEN)) unresolved.push({ ...r, why: "deferred" });
      if (!built.ok) {
        for (const r of batch) unresolved.push({ ...r, why: "refused" });
      } else {
        const { client } = built.studio;
        const subOf = (sub: string) => {
          let p = subs.get(sub);
          if (!p) {
            requests++;
            p = client.getSubscription(sub).then(
              (s) => (s.kind === "ok" ? { title: s.value.title, origin: s.value.origin } : s.kind === "not-found" ? ("gone" as const) : s.kind === "forbidden" ? { title: "", origin: null } : ("error" as const)),
              () => "error" as const,
            );
            subs.set(sub, p);
            void p.then((v) => v === "error" && subs.delete(sub)); // an answer that failed is asked again next time
          }
          return p;
        };
        const one = async (r: MissingRef): Promise<void> => {
          const k = keyOf(r);
          const fail = (why: MissingWhy): void => void (unresolved.push({ ...r, why }), lost.set(k, { why, at: deps.now() }));
          const s = await subOf(r.sub);
          if (s === "gone") return fail("unfollowed");
          if (s === "error") return fail("offline");
          requests++;
          let res;
          try {
            res = await client.getImported(r.sub, r.id);
          } catch {
            return fail("offline");
          }
          if (res.kind === "not-found") return fail("not-imported");
          if (res.kind !== "ok") return fail(res.kind === "error" ? (res.status === 0 || res.status >= 500 || res.status === 429 ? "offline" : "refused") : "refused");
          const post = res.value.row ? postFromImported(res.value.row, r.sub, s) : null;
          if (!post) return fail("refused");
          got.set(k, post);
          posts.push(post);
        };
        // Six at a time; once the budget is spent no new request starts and the rest wait for the next open.
        const queue = [...batch];
        const worker = async (): Promise<void> => {
          for (;;) {
            const r = queue.shift();
            if (!r) return;
            if (deps.now() - start > MISSING_BUDGET_MS) {
              unresolved.push({ ...r, why: "deferred" });
              continue;
            }
            await one(r);
          }
        };
        await Promise.all(Array.from({ length: Math.min(MISSING_PARALLEL, batch.length) }, worker));
      }
      const why: Partial<Record<MissingWhy, number>> = {};
      for (const u of unresolved) why[u.why] = (why[u.why] ?? 0) + 1;
      last = { named: seen.size, fetched: posts.length, unresolved: unresolved.length, why, requests };
      return { posts, unresolved };
    },
  };
}
