// The reader's saved list: where it lives, how it is read back, and when it is written. Moved out of main.ts unchanged in behaviour; every dependency is injected
// (the file port, the clock, the timers), so it is tested without Obsidian (tests/app/readerCacheStore.test.ts). What the file holds and how it is checked is
// `ui/readerCache.ts`; this module only moves it to and from the plugin's own folder. It holds other people's posts, so it never goes anywhere else.
import type { InboundMention, ReadingPost } from "../studio/reading";
import { parseReaderCache, readerCacheOf } from "../ui/readerCache";

/** A write that comes within this long after another replaces it: the list is saved once, a moment after the last change. */
export const CACHE_WRITE_DELAY_MS = 3000;

export interface ReaderCacheFiles {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<unknown>;
  remove(path: string): Promise<unknown>;
}

export interface ReaderCacheDeps {
  files: ReaderCacheFiles;
  /** The cache file's path, inside the plugin's own folder. */
  path: () => string;
  /** The origin of the connected Studio, or null when none is usable (nothing is read or written then). */
  origin: () => string | null;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
  warn: (line: string) => void;
}

export interface ReaderCacheData { posts: ReadingPost[]; mentions: InboundMention[] }
export type SavedList = NonNullable<ReturnType<typeof parseReaderCache>>;

export interface ReaderCacheStore {
  /** The saved list for the connected Studio while it is fresh; null when absent, stale, of another Studio, unreadable or when no Studio is usable. Never throws. */
  read(): Promise<SavedList | null>;
  /** Save the list a moment from now (a newer call before then replaces this one). */
  write(data: ReaderCacheData): void;
  /** Delete the file; rejects when there is none or it cannot be removed. */
  clear(): Promise<unknown>;
}

export function createReaderCacheStore(deps: ReaderCacheDeps): ReaderCacheStore {
  let timer: number | null = null;
  const cancel = (): void => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  return {
    async read() {
      try {
        const path = deps.path();
        if (!(await deps.files.exists(path))) return null;
        const raw = JSON.parse(await deps.files.read(path)) as unknown;
        const origin = deps.origin();
        if (origin === null) return null;
        return parseReaderCache(raw, origin, deps.now());
      } catch {
        return null;
      }
    },
    write(data) {
      cancel();
      const wrote = deps.origin(); // the connection these rows were read for
      timer = deps.setTimer(() => {
        timer = null;
        const origin = deps.origin();
        if (origin === null || origin !== wrote) return; // the connection was switched (or lost) while the write waited: these rows are not written under another Studio (#492)
        const text = JSON.stringify(readerCacheOf(data.posts, data.mentions, origin, deps.now()));
        void deps.files.write(deps.path(), text).catch((err: unknown) => deps.warn(`reader cache not written: ${err instanceof Error ? err.message : String(err)}`));
      }, CACHE_WRITE_DELAY_MS);
    },
    clear: () => (cancel(), deps.files.remove(deps.path())), // a delayed write must not bring the file back
  };
}
