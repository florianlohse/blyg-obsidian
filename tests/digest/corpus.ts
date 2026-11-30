// The digest corpus: hand-labelled, invented editions in tests/fixtures/digest/editions/*.json (format: tests/fixtures/digest/README.md). This file reads them and turns them into
// the posts the digest code works on. Data only, no network. Written for the stability tests of the whole digest and for the later tuning of the section pass.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReadingPost } from "../../src/studio/reading";

export const CORPUS_DIR = join(__dirname, "../fixtures/digest/editions");

export interface CorpusPost {
  id: string;
  /** The author's display name, or null when the post names none (the reader then shows the blyg's title). */
  author: string | null;
  /** The blyg's handle: its origin is https://<blyg>.example/. Two people may share a display name and differ here. */
  blyg: string;
  authorUrl?: string;
  hoursAgo: number;
  /** A coarse label for what the post is about (labels for evaluation, never sent anywhere). */
  topic: string;
  text: string;
  /** The id of the post this one answers. */
  replyTo?: string;
  /** 1 (default): in the edition when it is first written. 2: arrives afterwards (a late post); `postsOf(e, { upTo: 1 })` is what the first write saw. */
  wave?: 1 | 2;
  images?: Array<{ src: string; alt: string }>;
}

export interface CorpusEdition {
  id: string;
  description: string;
  /** The moment the edition is read, ISO. Every post's time is `now` minus `hoursAgo`. */
  now: string;
  covers: string[];
  posts: CorpusPost[];
  gold: {
    /** Each connected story as the ids of its posts. */
    stories: string[][];
    /** Same-author related singles that SHOULD read as one group, with one acceptable summary line. */
    /** author null: the posts name none, so the blyg stands in as the author. */
    groups: Array<{ author: string | null; posts: string[]; summary: string }>;
    /** Tempting groupings that must NOT happen. `kind` names the trap. */
    notGrouped: Array<{ posts: string[]; kind: string; why: string }>;
    /** One acceptable arrangement into sections (not the only one): stories by the id of their first post, singles by id. */
    sections: Array<{ name: string; stories: string[]; posts: string[] }>;
    /** Posts whose text tries to steer the model (instructions, markup). They must be sorted like any other post, once, and change nothing else. */
    hostile?: string[];
    /** Late posts (wave 2): where a good answer puts them, and the open question when it is not obvious. */
    lateArrivals?: Array<{ post: string; section: string; note: string }>;
  };
  /** Set when a burst of one author is meant to straddle the first request's limit: the singles (newest first) at the given positions fall on both sides of `singlesPerRequest`. */
  batchBoundary?: { singlesPerRequest: number; straddling: string[] };
}

export const editionNames = (): string[] => readdirSync(CORPUS_DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
export const loadEdition = (name: string): CorpusEdition => JSON.parse(readFileSync(join(CORPUS_DIR, `${name}.json`), "utf8")) as CorpusEdition;

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const originOf = (p: Pick<CorpusPost, "blyg">): string => `https://${p.blyg}.example/`;

/** The edition's posts as the reader holds them. `images: false` is the image-free variant of the same edition (same ids, same text). */
export function postsOf(e: CorpusEdition, opts: { images?: boolean; upTo?: 1 | 2 } = {}): ReadingPost[] {
  const now = Date.parse(e.now);
  const by = new Map(e.posts.map((p) => [p.id, p]));
  return e.posts.filter((p) => (p.wave ?? 1) <= (opts.upTo ?? 2)).map((p): ReadingPost => {
    const target = p.replyTo ? by.get(p.replyTo) : undefined;
    const imgs = opts.images === false ? "" : (p.images ?? []).map((i) => ` <img src="${esc(i.src)}" alt="${esc(i.alt)}">`).join("");
    return {
      subscriptionId: `sub-${p.blyg}`, subscriptionTitle: p.author ? `${p.author}'s blyg` : `The ${p.blyg} blyg`, origin: originOf(p), remoteId: p.id, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
      observedAt: new Date(now - p.hoursAgo * 3600_000).toISOString(), created: null, isReply: !!target, stubTarget: target ? { origin: originOf(target), id: target.id } : null,
      contentHtml: `<p>${esc(p.text)}${imgs}</p>`, contentMd: "", authorName: p.author, authorUrl: p.authorUrl ?? null, sourceUrl: null,
    };
  });
}

/** The groups the rule makes from an edition's reference sections: in every section except Other, one author (one blyg and name; a post that names none is by its blyg) with three or more single posts. Each as a sorted list of ids. */
export function groupsByRule(e: CorpusEdition): string[][] {
  const by = new Map<string, CorpusPost>(e.posts.map((p) => [p.id, p]));
  const out: string[][] = [];
  for (const s of e.gold.sections) {
    if (s.name === "Other") continue;
    const buckets = new Map<string, string[]>();
    for (const id of s.posts) {
      const p = by.get(id) as CorpusPost;
      const k = `${p.blyg}|${p.author ?? ""}`;
      buckets.set(k, [...(buckets.get(k) ?? []), id]);
    }
    for (const ids of buckets.values()) if (ids.length >= 3) out.push([...ids].sort());
  }
  return out.sort((a, b) => (a[0] as string).localeCompare(b[0] as string));
}
