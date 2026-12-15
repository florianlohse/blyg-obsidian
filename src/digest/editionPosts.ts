// The edition keeps its inputs (increment 3c). The saved list holds the newest 200 posts, so a busy day's older posts fell out of the edition on a cold start, a Refresh or a return from the Feed.
// This device keeps the posts of the last few days in a small file of its own in plugin storage (`digest-posts-<device>.json`): the edition's posts are the list's plus the posts only this file
// still holds ("retained"). Pure functions and one class over two ports. What is stored: the same fields the reader's saved list keeps (a post of someone else's blyg, its body without the
// Markdown), for RETAIN_MS after the later of its two times, at most RETAIN_MAX posts; it is deleted with them. Never in the vault's notes, never synced (the file name carries this device's id).
import type { ReadingPost } from "../studio/reading";
import { eligiblePosts } from "./daily";
import { postFromCache } from "../ui/readerCache";
import type { FillInfo } from "../app/readerFill";
import { effectiveTime } from "./windowRule";

/** How long a post is kept after its later time (3 days: the window is a day and a few hours, and a window may move on by a day). */
export const RETAIN_MS = 3 * 24 * 3600_000;
/** The most posts the file keeps (the newest by `observedAt`). About 1.9 KB a post (measured on a device), so at most about 2.3 MB. Per device; a vault sync may still copy the file to the other devices. */
export const RETAIN_MAX = 1200;

const seen = (p: ReadingPost): number => Date.parse(p.observedAt) || 0;
const key = (p: ReadingPost): string => `${p.subscriptionId}/${p.remoteId}`;

/** What a walk down to the window's start found: where it stopped, and why. */
export interface Coverage {
  /** The window start it was made for. */
  since: number;
  at: number;
  /** The window is read: the walk passed its start, or the Studio's list ended. */
  complete: boolean;
  ended: boolean;
  /** The walk stopped at its page cap with more to read. */
  capped: boolean;
  /** The walk was cut off (an error after some pages, a list that kept changing). */
  interrupted: boolean;
  /** The oldest `observedAt` it reached (null: none). */
  oldest: number | null;
}

export function coverageOf(since: number, fill: FillInfo, now: number): Coverage {
  return { since, at: now, complete: (fill.reached || fill.ended) && !fill.interrupted, ended: fill.ended, capped: fill.capped, interrupted: fill.interrupted, oldest: fill.oldest };
}

/**
 * What the page says when the read back to the edition's start did not finish (#446): what is affected, why, and what to do. Never the vague "did not finish": a post already on the page is
 * whole (its text came with the read); what may be missing is OLDER posts of the window, which are not shown anywhere yet. null: the window was read.
 */
export function coverageNote(c: Coverage | null): string | null {
  if (c === null || c.complete) return null;
  const head = "Some older posts of this edition may be missing";
  if (c.interrupted) return `${head}: your Studio stopped answering part-way through the read, so the posts shown are whole but the oldest ones did not arrive. Update again to read the rest.`;
  if (c.capped) return `${head}: this edition reaches further back than one update reads. The posts shown are whole; the oldest are in the Feed under "Load older posts".`;
  return `${head}: the read back to the start of this edition did not finish. The posts shown are whole. Update again to read the rest.`;
}

/** What the digest knows when it decides whether to walk down to the window's start. */
export interface FillPlan {
  since: number;
  coverage: Coverage | null;
  /** Posts of the window that only this device's file holds. */
  retainedOnly: number;
}

/**
 * A walk down to the window's start is made when none was made for this window, when the last one was not complete, or when the Studio's counters moved and some posts are held only here
 * (their read mark, version or withdrawal may have changed, and the quick read does not look that far back). Otherwise the Refresh reads only the newest rows, as the feed does.
 */
export function needsFill(plan: FillPlan, readingMoved: boolean): boolean {
  const c = plan.coverage;
  if (c === null || c.since !== plan.since || !c.complete) return true;
  return readingMoved && plan.retainedOnly > 0;
}

/**
 * `list` joined with the posts of `pool` it does not hold: a post in the list wins (its version, read mark and withdrawal are the Studio's latest) and replaces its snapshot. The new pool keeps
 * the list's posts that take part in a Daily (`eligiblePosts`: a blyg's and the owner's own), and the old pool's posts, while they are younger than RETAIN_MS by their later time, at most RETAIN_MAX, newest first.
 */
export function retainPosts(pool: readonly ReadingPost[], list: readonly ReadingPost[], now: number): { posts: ReadingPost[]; pool: ReadingPost[]; retainedOnly: number } {
  const inList = new Set(list.map(key));
  const retained = pool.filter((p) => !inList.has(key(p)));
  const young = (p: ReadingPost): boolean => Math.max(effectiveTime(p), seen(p)) >= now - RETAIN_MS;
  const next = [...eligiblePosts(list), ...retained].filter(young).sort((a, b) => seen(b) - seen(a) || (key(a) < key(b) ? -1 : 1)).slice(0, RETAIN_MAX).map((p) => ({ ...p, contentMd: "" }));
  return { posts: [...list, ...retained], pool: next, retainedOnly: retained.length };
}

interface PoolFile {
  v: 1;
  coverage: Coverage | null;
  posts: ReadingPost[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function parseCoverage(raw: unknown): Coverage | null {
  if (!isObj(raw)) return null;
  const since = num(raw.since);
  const at = num(raw.at);
  if (since === null || at === null) return null;
  return { since, at, complete: raw.complete === true, ended: raw.ended === true, capped: raw.capped === true, interrupted: raw.interrupted === true, oldest: num(raw.oldest) };
}

/** A stored file read defensively: a post that does not parse is dropped, a file that does not parse is an empty pool. */
export function parsePool(raw: unknown): PoolFile {
  if (!isObj(raw) || raw.v !== 1) return { v: 1, coverage: null, posts: [] };
  const posts = (Array.isArray(raw.posts) ? raw.posts : []).slice(0, RETAIN_MAX).map(postFromCache).filter((p): p is ReadingPost => p !== null);
  return { v: 1, coverage: parseCoverage(raw.coverage), posts };
}

export interface PoolPorts {
  read: () => Promise<unknown>;
  write: (text: string) => Promise<void>;
}

/** The pool over its file: read once, written only when what it holds changed. Calls are queued one after another. */
export class PostPool {
  private file: PoolFile | null = null;
  private last = "";
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly ports: PoolPorts, private readonly now: () => number = Date.now) {}

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => undefined);
    return run;
  }
  private async load(): Promise<PoolFile> {
    if (this.file === null) {
      this.file = parsePool(await this.ports.read().catch(() => null));
      this.last = JSON.stringify(this.file);
    }
    return this.file;
  }
  private async save(f: PoolFile): Promise<void> {
    this.file = f;
    const text = JSON.stringify(f);
    if (text === this.last) return;
    // Persisted only after the write worked: a rejected write leaves `last` as it was, so the next identical call tries again (#492).
    await this.ports.write(text).then(() => void (this.last = text), () => undefined);
  }

  /** The edition's posts for this list (see `retainPosts`); the file is updated. */
  retain(list: readonly ReadingPost[]): Promise<{ posts: ReadingPost[]; retainedOnly: number }> {
    return this.queue(async () => {
      const f = await this.load();
      const r = retainPosts(f.posts, list, this.now());
      await this.save({ ...f, posts: r.pool });
      return { posts: r.posts, retainedOnly: r.retainedOnly };
    });
  }
  coverage(): Promise<Coverage | null> {
    return this.queue(async () => (await this.load()).coverage);
  }
  setCoverage(c: Coverage): Promise<void> {
    return this.queue(async () => void (await this.save({ ...(await this.load()), coverage: c })));
  }
}
