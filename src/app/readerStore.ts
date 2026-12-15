// The reader's one plain cache (reader sync D3, phase 3). It replaces two files that held the same kind of rows: the Feed's startup file (the newest 200 posts) and the Daily's
// pool (the posts of the last 3 days, at most 1200). One file per device and per connection, `reader/<connection key>.<device>.json` in the plugin's own folder: rows, mentions and
// the Daily's coverage together, written atomically (a temporary file, then a rename). The Studio is the history; this is a speed and offline aid, never an archive.
//
// Rows are merged, never replaced: a read that brought fewer rows than are held leaves the rest. What is kept: the newest KEEP_NEWEST rows, and the rows of the last RETAIN_MS (the Daily's
// window and its margin), at most RETAIN_MAX in all. It holds other people's posts, so it only ever lives in the plugin's own folder (never a note), only for the Studio it was made for,
// and nothing read back is trusted (every row is rebuilt field by field). The file name carries the connection key (a hash of the origin) and this device's id, never a token.
// The two older files are read once when they hold something newer than this one, and are left where they are (so a build before this one still works); clearing removes all of them.
import type { InboundMention, ReadingPost } from "../studio/reading";
import { hashText } from "../digest/llm";
import { parsePool, retainPosts, RETAIN_MAX, type Coverage, type PoolPorts } from "../digest/editionPosts";
import { parseReaderCache, postFromCache } from "../ui/readerCache";
import { keyOf } from "../ui/readerSync";
import type { ReaderCacheData, ReaderCacheStore, SavedList } from "./readerCacheStore";

/** A write that comes within this long after another replaces it. */
export const STORE_WRITE_DELAY_MS = 3000;
/** The newest rows are always kept, however old (a quiet blyg still shows its last posts). Starting value (a judgment call, reader sync D3). */
export const KEEP_NEWEST = 400;
const MENTIONS_MAX = 200;
const FRESH_MS = 14 * 24 * 3600 * 1000;

export interface StoreFiles {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<unknown>;
  remove(path: string): Promise<unknown>;
  /** Rename over an existing file; may throw (some platforms refuse to replace). */
  rename(from: string, to: string): Promise<unknown>;
  mkdir(dir: string): Promise<unknown>;
  /** The files directly inside `dir` (full paths); empty when there is none. */
  list(dir: string): Promise<string[]>;
}

export interface ReaderStoreDeps {
  files: StoreFiles;
  /** The plugin's own folder. */
  dir: () => string;
  /** This device's id (the same one the Daily's sync uses). */
  device: () => string;
  /** The origin of the connected Studio, or null when none is usable (nothing is read or written then). */
  origin: () => string | null;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
  warn: (line: string) => void;
}

/** What the report says about the store (`R-store`): counts only. */
export interface StoreFacts {
  rows: number;
  bytes: number;
  /** The `observedAt` of the oldest row held (UTC day), or null. */
  oldestDay: string | null;
  /** Files of another device in the store's folder (does the vault's sync copy plugin files?). */
  foreign: number;
  /** Rows came from the older files at the last load. */
  migrated: boolean;
}

export interface ReaderStore extends ReaderCacheStore {
  /** The Daily's side: the pool and its coverage, over the same rows. */
  pool: PoolPorts;
  facts(): Promise<StoreFacts | null>;
}

interface Model {
  key: string;
  origin: string;
  rows: Map<string, ReadingPost>;
  mentions: InboundMention[];
  coverage: Coverage | null;
  savedAt: number;
  dirty: boolean;
  migrated: boolean;
}

const time = (p: ReadingPost): number => Date.parse(p.observedAt) || 0;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The connection's key: a hash of its origin. */
export const connectionKey = (origin: string): string => hashText(origin).slice(0, 10);

/** Put rows into the model: a row replaces the one held unless its version is lower (a version never goes down; a withdrawal is a version too). */
function put(m: { rows: Map<string, ReadingPost> }, rows: Iterable<ReadingPost>): void {
  for (const p of rows) {
    const have = m.rows.get(keyOf(p));
    if (!have || p.version >= have.version) m.rows.set(keyOf(p), p.contentMd === "" ? p : { ...p, contentMd: "" });
  }
}

/** What stays: the newest KEEP_NEWEST rows, the rows still young (the Daily's retention window), at most RETAIN_MAX. Newest first. */
export function pruneRows(rows: Iterable<ReadingPost>, now: number): ReadingPost[] {
  const sorted = [...rows].sort((a, b) => time(b) - time(a) || (keyOf(a) < keyOf(b) ? -1 : 1));
  const young = new Set(retainPosts(sorted, [], now).pool.map(keyOf)); // the same rule the Daily's pool always used (3 days after a post's later time)
  return sorted.filter((p, i) => i < KEEP_NEWEST || young.has(keyOf(p))).slice(0, RETAIN_MAX);
}

export function createReaderStore(deps: ReaderStoreDeps): ReaderStore {
  let model: Model | null = null;
  let timer: number | null = null;
  let loading: Promise<Model | null> | null = null;
  const dirOf = (): string => `${deps.dir()}/reader`;
  const pathOf = (key: string): string => `${dirOf()}/${key}.${deps.device()}.json`;
  const legacyList = (): string => `${deps.dir()}/reader-cache.json`;
  const legacyPool = (): string => `${deps.dir()}/digest-posts-${deps.device()}.json`;
  const readJson = async (path: string): Promise<unknown> => ((await deps.files.exists(path)) ? (JSON.parse(await deps.files.read(path)) as unknown) : null);

  const fromFile = (raw: unknown, origin: string): { rows: ReadingPost[]; mentions: InboundMention[]; coverage: Coverage | null; savedAt: number } | null => {
    if (!isObj(raw) || raw.v !== 2 || raw.origin !== origin || typeof raw.savedAt !== "number" || !Array.isArray(raw.posts)) return null;
    if (deps.now() - raw.savedAt > FRESH_MS || raw.savedAt > deps.now() + 60_000) return null;
    const rows = raw.posts.slice(0, RETAIN_MAX).map(postFromCache).filter((p): p is ReadingPost => p !== null);
    // The mentions and the coverage go through the older parsers, which check every field.
    const legacy = parseReaderCache({ v: 1, origin, savedAt: raw.savedAt, posts: raw.posts.slice(0, 1), mentions: raw.mentions }, origin, deps.now());
    const coverage = parsePool({ v: 1, coverage: raw.coverage, posts: [] }).coverage;
    return { rows, mentions: legacy?.mentions ?? [], coverage, savedAt: raw.savedAt };
  };

  const load = (): Promise<Model | null> => {
    const origin = deps.origin();
    if (origin === null) return Promise.resolve(null);
    const key = connectionKey(origin);
    if (model && model.key === key) return Promise.resolve(model);
    if (loading) return loading.then((m) => (m && m.key === key ? m : load()));
    const run = (async (): Promise<Model | null> => {
      const m: Model = { key, origin, rows: new Map(), mentions: [], coverage: null, savedAt: 0, dirty: false, migrated: false };
      try {
        const own = fromFile(await readJson(pathOf(key)), origin);
        if (own) {
          for (const p of own.rows) m.rows.set(keyOf(p), p);
          Object.assign(m, { mentions: own.mentions, coverage: own.coverage, savedAt: own.savedAt });
        }
      } catch {
        /* an unreadable file is an empty store; the next write replaces it */
      }
      // The two older files: read when they hold something newer than this file (always the first time; again after a build before this one wrote them).
      try {
        const old = parseReaderCache(await readJson(legacyList()), origin, deps.now());
        if (old && old.savedAt > m.savedAt) {
          put(m, old.posts);
          m.mentions = old.mentions;
          m.savedAt = old.savedAt;
          m.dirty = m.migrated = true;
          // The old pool carried no origin: it is trusted only next to a list of this Studio.
          const pool = parsePool(await readJson(legacyPool()).catch(() => null));
          put(m, pool.posts);
          if (m.coverage === null) m.coverage = pool.coverage;
        }
      } catch {
        /* the older files are an optional extra */
      }
      return m;
    })();
    loading = run;
    return run.then((m) => {
      if (loading === run) loading = null;
      if (m && deps.origin() === m.origin) model = m;
      if (m?.dirty) schedule();
      return m;
    });
  };

  const persist = async (): Promise<void> => {
    const m = model;
    if (!m || !m.dirty || deps.origin() !== m.origin) return; // the connection was switched while the write waited: these rows are not written under another Studio
    const path = pathOf(m.key);
    const rows = pruneRows(m.rows.values(), deps.now());
    m.rows = new Map(rows.map((p) => [keyOf(p), p]));
    const file = { v: 2, origin: m.origin, savedAt: deps.now(), posts: rows.map((p) => ({ ...p, contentMd: "" })), mentions: m.mentions.slice(0, MENTIONS_MAX), coverage: m.coverage };
    m.dirty = false;
    try {
      await deps.files.mkdir(dirOf()).catch(() => undefined);
      await deps.files.write(`${path}.tmp`, JSON.stringify(file));
      try {
        await deps.files.rename(`${path}.tmp`, path);
      } catch {
        await deps.files.remove(path).catch(() => undefined); // a platform that will not rename over a file
        await deps.files.rename(`${path}.tmp`, path);
      }
      m.savedAt = file.savedAt;
    } catch (err) {
      m.dirty = true; // tried again with the next change
      deps.warn(`reader store not written: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  function schedule(): void {
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(() => {
      timer = null;
      void persist();
    }, STORE_WRITE_DELAY_MS);
  }
  const cancel = (): void => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };

  const asSaved = (m: Model): SavedList | null => (m.rows.size === 0 ? null : { posts: pruneRows(m.rows.values(), deps.now()), mentions: m.mentions, savedAt: m.savedAt || deps.now(), studioOrigin: m.origin });

  return {
    async read() {
      try {
        const m = await load();
        return m ? asSaved(m) : null;
      } catch {
        return null;
      }
    },
    write(data: ReaderCacheData) {
      void load().then((m) => {
        if (!m) return;
        put(m, data.posts);
        m.mentions = data.mentions;
        m.dirty = true;
        schedule();
      });
    },
    async clear() {
      cancel();
      model = null;
      const origin = deps.origin();
      const paths = [legacyList(), legacyPool(), ...(origin ? [pathOf(connectionKey(origin))] : [])];
      let removed = 0;
      for (const p of paths) if (await deps.files.exists(p).catch(() => false)) removed += (await deps.files.remove(p).then(() => 1, () => 0));
      if (removed === 0) throw new Error("no saved list");
    },
    pool: {
      async read() {
        const m = await load().catch(() => null);
        if (!m) return null;
        return { v: 1, coverage: m.coverage, posts: retainPosts([...m.rows.values()], [], deps.now()).pool };
      },
      async write(text: string) {
        const m = await load();
        if (!m) return;
        const file = parsePool(JSON.parse(text) as unknown);
        put(m, file.posts);
        m.coverage = file.coverage;
        m.dirty = true;
        schedule();
      },
    },
    async facts() {
      const m = await load().catch(() => null);
      if (!m) return null;
      const own = `.${deps.device()}.json`;
      const names = (await deps.files.list(dirOf()).catch(() => [])).map((p) => p.slice(p.lastIndexOf("/") + 1));
      const bytes = JSON.stringify([...m.rows.values()].map((p) => ({ ...p, contentMd: "" }))).length;
      const oldest = m.rows.size ? Math.min(...[...m.rows.values()].map(time).filter((t) => t > 0)) : null;
      return { rows: m.rows.size, bytes, oldestDay: oldest !== null && Number.isFinite(oldest) ? new Date(oldest).toISOString().slice(0, 10) : null, foreign: names.filter((n) => n.endsWith(".json") && !n.endsWith(own)).length, migrated: m.migrated };
    },
  };
}
