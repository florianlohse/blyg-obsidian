// S15 chunk 2b: what the reader needs to show a mention like a post. A mention row says who mentioned one of the owner's items and where; the TEXT of the
// mentioning item comes from the reading list when the Studio reads that blyg, otherwise from a peek at it by address (no subscription needed).
import type { App } from "obsidian";
import type { StudioPeek } from "../studio/types";
import type { InboundMention, ReadingPost } from "../studio/reading";

/** Two addresses of the same blyg: case of the host and a closing slash do not matter. */
export function sameOrigin(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const norm = (u: string): string => u.trim().replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
}

/** The post a mention comes from, when the Studio already reads that blyg and holds it. */
export function postOfMention(posts: ReadingPost[], m: InboundMention): ReadingPost | null {
  if (!m.sourceId) return null;
  return posts.find((p) => p.remoteId === m.sourceId && sameOrigin(p.origin, m.sourceOrigin)) ?? null;
}

/**
 * A post made from a peek, to open like any post. `subscriptionId` is "" when the Studio does not read that blyg: such a post has no read mark and
 * cannot be replied to from here (there is nothing to quote it from), and the view says so.
 */
export function postFromPeek(m: InboundMention, peek: StudioPeek): ReadingPost {
  return {
    subscriptionId: peek.subscriptionId ?? "",
    subscriptionTitle: m.sourceAuthorName ?? "",
    origin: peek.origin,
    remoteId: peek.id,
    kind: peek.kind === "thread" ? "thread" : "fragment",
    withdrawn: peek.kind === "withdrawn",
    version: peek.version,
    readVersion: null,
    observedAt: m.firstSeen,
    created: m.firstSeen || null,
    isReply: m.relation === "stub",
    contentHtml: peek.kind === "withdrawn" ? "" : peek.contentHtml,
    contentMd: "",
    authorName: m.sourceAuthorName,
    authorUrl: null,
    sourceUrl: peek.url || m.sourcePage,
  };
}

/** What the mention is, in one line: "Name replied to". The item it is about follows on its own line. */
export const mentionLead = (m: InboundMention): string => `${m.sourceAuthorName ?? hostOf(m.sourceOrigin) ?? "Someone"} ${mentionVerb(m.relation)}`;

/** The badge a mention card carries: what the post did to your item, in a few words ("replied to you"). */
export function mentionBadge(r: InboundMention["relation"]): string {
  switch (r) {
    case "stub": return "replied to you";
    case "transclusion": return "quoted you";
    case "fork": return "forked yours";
    case "source": return "cited you";
    default: return "linked to you"; // #263: no relation = an ordinary link to the item (the Studio lists exactly stub, transclusion, fork and source besides)
  }
}

function mentionVerb(r: InboundMention["relation"]): string {
  switch (r) {
    case "stub": return "replied to your item";
    case "transclusion": return "quoted your item";
    case "fork": return "forked your item";
    case "source": return "cited your item";
    default: return "linked to your item";
  }
}

export function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** Mentions worth showing: not hidden by the owner, not failed or gone; the newest first. */
export function visibleMentions(all: InboundMention[]): InboundMention[] {
  return all
    .filter((m) => !m.hidden && (m.status === "verified" || m.status === "pending"))
    .map((m, i) => ({ m, i, t: Date.parse(m.firstSeen) }))
    .sort((a, b) => (Number.isFinite(a.t) && Number.isFinite(b.t) && a.t !== b.t ? b.t - a.t : a.i - b.i))
    .map((x) => x.m);
}

/** Run `jobs` with at most `limit` at a time (the peeks go to other people's blygs through the Studio: a long list must not flood it). */
export function limiter(limit: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: Array<() => void> = [];
  const next = (): void => {
    const go = waiting.shift();
    if (go) go();
  };
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    try {
      return await job();
    } finally {
      running--;
      next();
    }
  };
}

/** #315: the label of the Mentions tab: how many mentions are new since the reader last looked ("Mentions · 3 new"), else the total as before ("Mentions (7)"). */
export const mentionsLabel = (total: number, fresh: number): string => (fresh > 0 ? `Mentions · ${fresh} new` : `Mentions (${total})`);

/** Visible mentions first seen after `seenAt` (a time in ms). With no memory yet (null) nothing counts as new: the first look sets the mark, so old mentions are not announced as news. */
export function newMentionCount(all: InboundMention[], seenAt: number | null): number {
  if (seenAt === null) return 0;
  return visibleMentions(all).filter((m) => Date.parse(m.firstSeen) > seenAt).length;
}

const MENTIONS_SEEN_KEY = "blyg-mentions-seen-at";
/** Where the "last looked" time is kept: the host's (the settings, synced) when it has one, else this device's local storage. */
export interface SeenStore { at(): number | null; mark(): void }
const localStore = (app: App): SeenStore => ({
  at: () => {
    const v: unknown = app.loadLocalStorage(MENTIONS_SEEN_KEY);
    const n = typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  },
  mark: () => app.saveLocalStorage(MENTIONS_SEEN_KEY, String(Date.now())),
});
const storeOf = (app: App, host: { mentionsSeen?: SeenStore }): SeenStore => host.mentionsSeen ?? localStore(app);
/** When the Mentions tab was last looked at. The very first call sets the mark and answers null, so old mentions are not announced as news. */
export function mentionsSeenAt(app: App, host: { mentionsSeen?: SeenStore } = {}): number | null {
  const store = storeOf(app, host);
  const n = store.at();
  if (n !== null) return n;
  store.mark();
  return null;
}
export const markMentionsSeen = (app: App, host: { mentionsSeen?: SeenStore } = {}): void => storeOf(app, host).mark();
