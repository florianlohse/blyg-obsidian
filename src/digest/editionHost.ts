// The Daily's editions at run time: the records in plugin storage (`digest-editions.json`, ids only), the clock, and the AI texts of stable stories.
// Operations are queued one after another so the reader's open and the Daily's open cannot overwrite each other.
import type { ReadingPost } from "../studio/reading";
import { eligiblePosts, livePosts } from "./daily";
import { ensureEdition, parseEditions, windowOf, type EditionRec, type EditionStore } from "./edition";
import { cachedDigest, planClusters, type LlmDeps, type Outcome, type Written } from "./llm";
import type { Cluster } from "./cluster";
import { recordSections, withPostSections } from "./sectionRecord";
import { newMembers } from "./newMembers";
import { assignPosts, groupOf, type Grouped } from "./stable";
import { WINDOW_BY_CREATED } from "./windowRule";

export interface EditionPorts {
  read: () => Promise<unknown>;
  write: (text: string) => Promise<void>;
  now: () => number;
  /** The setting "Digest time", "HH:MM". */
  time: () => string;
  /** The synced store (src/digest/sync): when present it replaces `read`/`write`: every device's files are read and joined, only this device's are written. */
  sync?: { load: () => Promise<EditionStore>; save: (store: EditionStore, coverage?: ReadonlySet<string>) => Promise<void>; hold?: (id: number) => boolean };
}

export interface EditionInfo {
  id: number;
  since: number;
  until: number;
  grouped: Grouped;
  /** The automatic write's note for this edition (set once it was tried), and what its runs used so far. */
  auto?: { note?: string };
  usage?: { tokens: number; cost: number | null };
  /** The editor that wrote this edition's texts (absent: neutral). */
  editor?: string;
  /** The window rule the edition was made with (src/digest/windowRule.ts); absent: the older rule. */
  win?: number;
  /** How many posts the edition's record names (in a story or the Mixed bag) that this device does not hold: another device saw them first. 0 or absent: none. Withdrawn posts count as held. */
  missing?: number;
  /** The missing posts whose subscription the record knows (post id and subscription id): what the page can fetch from the Studio by id. */
  missingRefs?: Array<{ id: string; sub: string }>;
  /** True: this device is still checking whether another device made this edition; nothing was made or saved: `grouped` is only what the posts group into now. */
  checking?: true;
}

export class Editions {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly ports: EditionPorts) {}

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }
  private async load(): Promise<EditionStore> {
    try {
      if (this.ports.sync) return await this.ports.sync.load();
      return parseEditions(await this.ports.read());
    } catch {
      return parseEditions(null);
    }
  }
  private async save(store: EditionStore, coverage?: ReadonlySet<string>): Promise<void> {
    if (this.ports.sync) return void (await this.ports.sync.save(store, coverage).catch(() => undefined));
    await this.ports.write(JSON.stringify(store)).catch(() => undefined);
  }

  /** Open (or refresh) the current edition with the reader's posts: new posts join their stories or the Mixed bag; the record is saved. */
  open(posts: readonly ReadingPost[]): Promise<EditionInfo> {
    return this.queue(async () => {
      const now = this.ports.now();
      const r = ensureEdition(await this.load(), now, this.ports.time());
      const win = windowOf(r.edition, now);
      const byCreated = r.edition.win === WINDOW_BY_CREATED;
      const live = livePosts(posts, win.since, win.until, byCreated);
      const assigned = assignPosts(r.edition, live, now);
      const next = this.ports.sync && (r.created || assigned !== r.edition) ? withSubs(assigned, posts) : assigned; // the subscription table only travels through the synced store, and only with a write that happens anyway: a device that merely adopts an edition writes nothing
      const held = new Set(posts.map((p) => p.remoteId));
      // A story with saved text stays a story whatever its members' dates (I1): under the creation-date rule its members may lie outside the window, so they are resolved from every post held;
      // only the posts of the window can be single posts.
      const pool = byCreated ? withTextMembers(next, live, posts) : live;
      const drawn = byCreated ? new Set(live.map((p) => p.remoteId)) : undefined;
      const lost = missingInputs(next, held);
      const refs = lost > 0 ? missingRefs(next, held) : [];
      const info = { ...win, ...(next.win ? { win: next.win } : {}), ...(lost > 0 ? { missing: lost } : {}), ...(refs.length > 0 ? { missingRefs: refs } : {}) };
      if (r.created && this.ports.sync?.hold?.(r.edition.id)) return { ...info, grouped: groupOf(next, pool, held, drawn), checking: true }; // shown, not saved
      if (r.created || next !== r.edition) await this.save({ v: 1, editions: [...r.store.editions.filter((e) => e.id !== next.id), next] });
      return { ...info, grouped: groupOf(next, pool, held, drawn), ...(next.auto ? { auto: next.auto } : {}), ...(next.usage ? { usage: next.usage } : {}), ...(next.editor ? { editor: next.editor } : {}) };
    });
  }

  /** Change the current edition's record; saved. `coverage`: the post ids the change was made from (a run's view); the synced store leaves what it holds for other posts as it is. */
  update(id: number, fn: (e: EditionRec) => EditionRec, coverage?: ReadonlySet<string>): Promise<void> {
    return this.queue(async () => {
      const store = await this.load();
      const i = store.editions.findIndex((e) => e.id === id);
      const cur = store.editions[i];
      if (!cur) return;
      store.editions[i] = fn(cur);
      await this.save(store, coverage);
    });
  }

  /** The one automatic attempt of the current edition: true (and the edition is marked as tried, saved, with `by`: the claiming device) only if `allowed` says so and no attempt was made before. */
  claimAuto(allowed: (e: EditionRec) => boolean, by?: string): Promise<boolean> {
    return this.queue(async () => {
      const store = await this.load();
      const cur = store.editions.at(-1);
      if (!cur || cur.auto || !allowed(cur)) return false;
      store.editions[store.editions.length - 1] = { ...cur, auto: by ? { by } : {} };
      await this.save(store);
      return true;
    });
  }

  current(): Promise<EditionRec | null> {
    return this.queue(async () => (await this.load()).editions.at(-1) ?? null);
  }
}

/** How many posts the record names that `held` does not hold (the same inputs the report's I5-inputs check counts). */
export function missingInputs(rec: EditionRec, held: ReadonlySet<string>): number {
  return new Set([...rec.stories.flatMap((s) => s.posts), ...rec.mixed].filter((id) => !held.has(id))).size;
}

/** The record with the subscription of every held post it names (post id to subscription id); the same record when nothing is new. */
export function withSubs(rec: EditionRec, posts: readonly ReadingPost[]): EditionRec {
  let subs: Record<string, string> | null = null;
  for (const p of posts) if (p.subscriptionId !== "" && p.remoteId in rec.seen && (subs ?? rec.subs)?.[p.remoteId] !== p.subscriptionId) (subs ??= { ...rec.subs })[p.remoteId] = p.subscriptionId;
  return subs ? { ...rec, subs } : rec;
}

/** The posts the record names that `held` does not hold and whose subscription it knows: what can be fetched by id. */
export function missingRefs(rec: EditionRec, held: ReadonlySet<string>): Array<{ id: string; sub: string }> {
  const ids = new Set([...rec.stories.flatMap((s) => s.posts), ...rec.mixed].filter((id) => !held.has(id)));
  return [...ids].flatMap((id) => (rec.subs?.[id] ? [{ id, sub: rec.subs[id] }] : []));
}

/** `live`, and the held posts that are members of a story with saved text and are not in `live` (outside the window): the story stays drawn with all its members. */
function withTextMembers(rec: EditionRec, live: readonly ReadingPost[], posts: readonly ReadingPost[]): ReadingPost[] {
  const ids = new Set(rec.stories.filter((s) => s.textKey).flatMap((s) => s.posts));
  const have = new Set(live.map((p) => p.remoteId));
  const extra = eligiblePosts(posts).filter((p) => ids.has(p.remoteId) && !have.has(p.remoteId) && !p.withdrawn);
  return extra.length === 0 ? [...live] : [...live, ...extra];
}

/**
 * The AI texts for these stories: the text the record points to (its `txt/` reference, then the cache entry under it), else the text found by the story's current post set. Posts of the
 * story first seen after the text was written are marked (the page shows "+N new posts"). A story whose text exists is never shown without it because posts are missing here.
 */
export async function cachedStories(llm: Pick<LlmDeps, "settings" | "load">, rec: EditionRec | null, clusters: readonly Cluster[]): Promise<Array<Written | null>> {
  const byHash = await cachedDigest(llm, clusters);
  if (!rec) return byHash;
  const store = await llm.load();
  const model = llm.settings().model.trim();
  return byHash.map((w, i) => {
    const c = clusters[i];
    const s = c?.id ? rec.stories.find((x) => x.id === c.id) : undefined;
    if (!c || !s) return w;
    const e = s.textKey ? store.entries[s.textKey] : undefined;
    // New = first seen by the record after the text was written (newMembers.ts); a text found only by its post set has no time, so nothing is new.
    const fresh = s.textPosts ? { fresh: newMembers(rec, s, c.posts.map((p) => p.remoteId), e?.at) } : {};
    if (e && s.textPosts) return { headline: e.headline, summary: e.summary, model, posts: e.posts, ...fresh };
    return w ? { ...w, ...fresh } : null;
  });
}

/**
 * The stories whose saved text stands in a write, by position in `clusters`: the text covers every post this device holds, or posts joined after it but a recorded member is missing here
 * (a device that does not hold all of a story cannot write it again from fewer posts: the text stays, the page shows "+N new posts", nothing is sent). A story is written again only when
 * a recorded member is new and every recorded member is held.
 */
export async function keptStories(llm: Pick<LlmDeps, "settings" | "load">, rec: EditionRec, clusters: readonly Cluster[]): Promise<Map<number, Written>> {
  const saved = await cachedStories(llm, rec, clusters);
  const kept = new Map<number, Written>();
  saved.forEach((w, i) => {
    if (w && ((w.fresh?.length ?? 0) === 0 || (clusters[i]?.missing ?? 0) > 0)) kept.set(i, w);
  });
  return kept;
}

/** After "Write the digest": remember per story the text's key and the posts it was written from, and the story's section; per single post its section. */
export async function rememberWrite(llm: Pick<LlmDeps, "settings">, editions: Editions, id: number, clusters: readonly Cluster[], o: Outcome, singles: readonly ReadingPost[] = [], kept: ReadonlySet<number> = new Set(), coverage?: ReadonlySet<string>): Promise<void> {
  if (o.status !== "ok") return;
  const plan = planClusters(clusters, llm.settings().model.trim(), llm.settings().editor);
  await editions.update(id, (rec) => withPostSections({
    ...rec,
    stories: rec.stories.map((s) => {
      const i = clusters.findIndex((c) => c.id === s.id);
      const it = plan.find((x) => x.index === i);
      const c = clusters[i];
      if (!it || !c || !o.written[i]) return s;
      const sec = o.sections?.find((x) => x.ids.includes(i))?.name;
      if (kept.has(i)) return sec ? { ...s, section: sec } : s; // a kept story keeps its text and the posts it was written from; only its section follows the run
      return { ...s, textKey: it.cacheKey, textPosts: c.posts.map((p) => p.remoteId), ...(sec ? { section: sec } : {}) };
    }),
  }, singles, o.sections), coverage);
}

export { recordSections };
