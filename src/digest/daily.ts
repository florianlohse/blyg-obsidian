// The Daily as data: what the reader's saved list says about the window. No model, no network, no storage. Pure and deterministic.
//   Front page: the stories (clusters of two or more posts). Mixed bag: the posts that did not fit a story. Letters: others' words about the owner's own items (mentions). Corrections: posts revised after the first version.
//   Retractions: posts withdrawn. (From your notes: a later increment.)
// The reader's data carries no change note for a revised version (checked 2026-11: the Studio's reading rows have only `version` and `readVersion`), so `note` is ""
// unless a row brings `changeNote` (the view then asks the Studio's history of the imported item once per item and version: digest/changeNotes.ts); a correction always says "revised to vN" (`revised`) and, when the owner had read an older version, which one.
import { relationWords, type InboundMention, type ReadingPost } from "../studio/reading";
import { applyStoryRules, type StoryRules } from "./storyRules";
import { clusterPosts, firstSentence, postTime, type Cluster } from "./cluster";
import { isImageOnly, ownWords } from "./quotes";
import { IMAGE_POST } from "./singleLine";
import type { Grouped } from "./stable";
import type { SeenVersion } from "./versionMap";
import { effectiveTime } from "./windowRule";
import { EDITION_MS } from "./edition";

/** How many stories the front page shows; the rest are counted, not listed. */
export const FRONT_PAGE_MAX = 15;

export interface Letter {
  mention: InboundMention;
  /** The mentioning post, when the reader holds it. */
  post: ReadingPost | null;
  who: string;
  words: string;
  /** The first sentence of the mentioning post, or "". */
  headline: string;
  when: number;
}

export interface Correction {
  post: ReadingPost;
  headline: string;
  /** The author's change note for the latest version, or "" when the data holds none. */
  note: string;
  /** "revised to v3 (you read v2)": what the reader's data does say. */
  revised: string;
  when: number;
}

export interface Retraction {
  post: ReadingPost;
  headline: string;
  when: number;
}

export interface DailyModel {
  /** The edition's id (its cutoff), when the page is an edition: the masthead's day. */
  edition?: number;
  since: number;
  until: number;
  /** Posts that fall in the window: those of the blygs read and the owner's own (withdrawn ones are not counted). */
  postCount: number;
  /** Stories (two or more posts) on the front page: the only ones the AI layer is asked about. */
  front: Cluster[];
  /** Stories beyond FRONT_PAGE_MAX. */
  moreClusters: number;
  /** Those stories themselves: the page lists their posts under "Other posts". Stories beyond the front page that have saved text are in `kept` instead (when the page asked for them). */
  rest: Cluster[];
  /** Stories beyond FRONT_PAGE_MAX whose saved text the page shows: drawn as stories after the front page's, never written about again (no request is made for them). */
  kept: Cluster[];
  /** The posts that did not fit a story, newest story first. No AI request is made for them. */
  mixed: ReadingPost[];
  letters: Letter[];
  corrections: Correction[];
  retractions: Retraction[];
}

const inWindow = (t: number, since: number, until: number): boolean => t >= since && t <= until;

/**
 * The posts a Daily is made from, whoever wrote them (#424): the posts of the blygs read AND the owner's own published posts, which take part like anyone's (stories, conversations, the Mixed bag). Not
 * the posts no blyg holds (a quote of someone not read, `subscriptionId` "" and not own). An imported copy of an own item (the owner reads their own blyg too) is dropped: the own post stands for it,
 * so nothing appears twice. Reading state is the reader's: an own post is never unread, and nothing can be marked on it.
 */
export function eligiblePosts(posts: readonly ReadingPost[]): ReadingPost[] {
  const own = new Set(posts.filter((p) => p.own === true).map((p) => p.remoteId));
  return posts.filter((p) => (p.own === true || p.subscriptionId !== "") && (p.own === true || !own.has(p.remoteId)));
}

/** The posts of blygs read and the owner's own that fall in the window and are not withdrawn: what a Daily is made of. `byCreated`: the edition's window follows the creation date (src/digest/windowRule.ts); else `observedAt`. */
export const livePosts = (posts: readonly ReadingPost[], since: number, until: number, byCreated = false): ReadingPost[] =>
  eligiblePosts(posts).filter((p) => !p.withdrawn && inWindow(byCreated ? effectiveTime(p) : postTime(p), since, until));

/** What the page can say about how the Daily is made. */
export interface DailyOptions {
  /** The edition's window follows the creation date (its `win` rule); else `observedAt`. */
  created?: boolean;
  /** Stories beyond the front page with saved text are kept (drawn as stories), not folded into "Other posts". Off for a page without the AI layer. */
  keepText?: boolean;
  /** Which version of a post this device has seen, and when it first saw it (src/digest/versionMap.ts): it dates corrections. Absent: corrections follow the reader alone. */
  versions?: (id: string) => SeenVersion | undefined;
  /** #364: "v2" shows the edition with Stories earned by explicit links only (src/digest/storyRules.ts). Absent or "v1": as ever. A view only: nothing is stored. */
  storyRules?: StoryRules;
}

/** `grouped`: the stories and Mixed bag an edition has already settled (src/digest/stable.ts); absent: group the window's posts afresh. */
export function buildDaily(posts: readonly ReadingPost[], mentions: readonly InboundMention[], since: number, until: number, grouped?: Grouped, edition?: number, opts: DailyOptions = {}): DailyModel {
  const read = eligiblePosts(posts);
  const timeOf = opts.created ? effectiveTime : postTime;
  const fresh = read.filter((p) => inWindow(timeOf(p), since, until));
  const live = fresh.filter((p) => !p.withdrawn);
  const all = grouped ? [] : clusterPosts(live);
  const seen = applyStoryRules(opts.storyRules ?? "v1", grouped ? grouped.clusters : all.filter((c) => c.posts.length >= 2), grouped ? grouped.mixed : all.filter((c) => c.posts.length < 2).flatMap((c) => c.posts));
  const clusters = seen.clusters;
  const mixed = seen.mixed;

  const held = new Map<string, ReadingPost>();
  for (const p of read) held.set(p.remoteId, p);
  const letters: Letter[] = mentions
    .filter((m) => !m.hidden && (m.status === "verified" || m.status === "pending") && inWindow(Date.parse(m.firstSeen) || 0, since, until))
    .map((m): Letter => {
      const post = m.sourceId ? (held.get(m.sourceId) ?? null) : null;
      return {
        mention: m,
        post,
        who: m.sourceAuthorName ?? post?.authorName ?? post?.subscriptionTitle ?? "Someone",
        words: relationWords(m.relation),
        headline: post ? firstSentence(ownWords(post)) : "",
        when: Date.parse(m.firstSeen) || 0,
      };
    })
    .sort((a, b) => b.when - a.when || (a.mention.id < b.mention.id ? -1 : 1));

  // A correction: the reader had read an earlier version of the post and its current version was first seen by this device during the edition's own day (from its cutoff on: the window reaches
  // back 24 hours before the cutoff, but a rise belongs to one edition only), whatever the post's creation date. Posts of the whole list count (a post created long ago has no place in the
  // window itself); without a version map the first sight is not asked.
  const dayStart = edition ?? since + EDITION_MS;
  const corrections = read
    .filter((p) => !p.withdrawn && p.readVersion !== null && p.readVersion < p.version && (!opts.versions || ((v) => v?.version === p.version && inWindow(v.firstSeenAt, dayStart, until))(opts.versions(p.remoteId))))
    .map((p): Correction => ({
      post: p,
      headline: firstSentence(ownWords(p)) || (isImageOnly(p) ? IMAGE_POST : "(no text)"),
      note: p.changeNote ?? "",
      revised: p.readVersion !== null && p.readVersion < p.version ? `revised to v${p.version} (you read v${p.readVersion})` : `revised to v${p.version}`,
      when: postTime(p),
    }))
    .sort((a, b) => b.when - a.when || (a.post.remoteId < b.post.remoteId ? -1 : 1));

  const beyond = clusters.slice(FRONT_PAGE_MAX);
  const kept = opts.keepText ? beyond.filter((c) => c.hasText) : [];
  const retractions = fresh
    .filter((p) => p.withdrawn)
    .map((p): Retraction => ({ post: p, headline: firstSentence(ownWords(p)) || "(withdrawn)", when: postTime(p) }))
    .sort((a, b) => b.when - a.when || (a.post.remoteId < b.post.remoteId ? -1 : 1));

  return {
    ...(edition !== undefined ? { edition } : {}),
    since,
    until,
    postCount: live.length,
    front: clusters.slice(0, FRONT_PAGE_MAX),
    moreClusters: Math.max(0, beyond.length - kept.length),
    rest: opts.keepText ? beyond.filter((c) => !c.hasText) : beyond,
    kept,
    mixed,
    letters,
    corrections,
    retractions,
  };
}
