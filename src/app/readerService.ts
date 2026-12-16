// The reader's conversation with the Studio: when to ask it to fetch, how to leave it alone when it fails (Burrow's rule), and how the list is read.
// Moved out of main.ts unchanged in behaviour; every dependency is injected, so it is tested with a fake Studio and a fake clock (tests/app/readerService.test.ts).
import type { InboundMention, ReadingPost } from "../studio/reading";
import type { StudioClient } from "../studio/client";
import type { ReaderData, ReaderHost } from "../ui/ReaderView";
import { walkDown, type FillInfo } from "./readerFill";
import { backoffDelay, READER_PAGE, READER_PAGES, reachedKnown } from "../ui/readerSync";
import { createOlderReader } from "./readerOlder";
import { readerBuildMessage, readerText } from "./readerMessages";
import { createPolledFreshness } from "./readerFreshness";
import { createMissingFetcher, type MissingFetcher } from "./readerMissing";

/** What the service needs of the Studio build: the client, and the origin its answers came from. */
export type ReaderStudio = { ok: true; studio: { client: StudioClient; address: { origin: string } } } | { ok: false; message: string };

export interface ReaderServiceDeps {
  /** A fresh Studio client for the settings as they are now, or why there is none. */
  build: () => ReaderStudio;
  now: () => number;
  /** The posts loaded, kept for replies (see rememberPosts in main.ts). */
  rememberPosts: (posts: ReadingPost[]) => void;
  warn: (line: string) => void;
}

/** The service's memory. Exposed so tests (the real-Obsidian reader scenario sets it from outside) can put the reader into a back-off or out of its pause. */
export interface ReaderServiceState {
  trouble: { failures: number; until: number };
  checkedAt: number;
}

/** The digest's first fill (src/app/readerFill.ts): the list read down to the start of its window, with how the walk ended. */
export type FillFn = (o: { downTo: number; maxPages?: number; mentions: boolean; own: boolean; force?: boolean }) => Promise<{ ok: true; data: ReaderData; fill: FillInfo } | { ok: false; message: string }>;

export type ReaderService = Pick<ReaderHost, "checkForNew" | "changeMarks" | "load" | "loadOlder"> & { state: ReaderServiceState; fill: FillFn } & { /** Posts the Daily's edition names and this device does not hold, fetched from the Studio by id (readerMissing.ts). */ fetchMissing: MissingFetcher["fetch"]; missingFacts: MissingFetcher["facts"] };

/** A pause between checks: every check makes the Studio fetch every blyg it reads, so opening the reader again and again must not hammer them. */
export const CHECK_PAUSE_MS = 60_000;

export function createReaderService(deps: ReaderServiceDeps): ReaderService {
  let trouble = { failures: 0, until: 0 };
  let checkedAt = 0;
  // A Studio without change counters (contract 6): the marks are made by re-reading (readerFreshness.ts). `polled` is what the last look found.
  const polled = createPolledFreshness({ now: deps.now, pauseMs: CHECK_PAUSE_MS });
  let withoutCounters = false;

  /** In words, why the reader is not asking the Studio now, or null. */
  const backedOff = (): string | null => {
    const wait = trouble.until - deps.now();
    return wait > 0 ? readerText.backedOff(Math.max(1, Math.ceil(wait / 60_000))) : null;
  };
  const failed = (): void => {
    trouble.failures++;
    trouble.until = deps.now() + backoffDelay(trouble.failures);
  };
  const worked = (): void => {
    trouble = { failures: 0, until: 0 };
  };

  const missing = createMissingFetcher({ build: deps.build, now: deps.now });
  const older = createOlderReader({ build: deps.build, rememberPosts: deps.rememberPosts, failed, worked });

  const service: Omit<ReaderService, "fetchMissing" | "missingFacts"> = {
    loadOlder: () => older.loadOlder(),
    state: {
      get trouble() {
        return trouble;
      },
      set trouble(v) {
        trouble = v;
      },
      get checkedAt() {
        return checkedAt;
      },
      set checkedAt(v) {
        checkedAt = v;
      },
    },
    checkForNew: async (force) => {
      // (The reader asks only when the person pressed Refresh: the Studio fetches the blygs itself every half hour.)
      if (deps.now() - checkedAt < CHECK_PAUSE_MS) return { asked: false };
      const waiting = force ? null : backedOff();
      if (waiting) return { asked: false, reason: waiting };
      const built = deps.build();
      if (!built.ok) return { asked: false, reason: readerBuildMessage(built.message) };
      try {
        if (withoutCounters) await polled.startCheck(built.studio.client);
        const got = await built.studio.client.pollSubscriptions();
        if (got.kind === "ok") {
          checkedAt = deps.now();
          worked();
          return { asked: true, polling: got.value.polling };
        }
        if (got.kind === "forbidden") return { asked: false, reason: readerText.pollForbidden };
        if (got.kind === "error") failed();
        return { asked: false, reason: readerText.pollFailed };
      } catch {
        failed();
        return { asked: false, reason: readerText.pollUnreachable };
      }
    },
    changeMarks: async () => {
      if (backedOff()) return null;
      const built = deps.build();
      if (!built.ok) return null;
      try {
        const got = await built.studio.client.changes();
        if (got.kind !== "ok") {
          if (got.kind === "error") failed();
          return null;
        }
        worked();
        withoutCounters = got.value === null;
        if (got.value === null) {
          const made = await polled.marks(built.studio.client);
          if (made.kind !== "ok") {
            if (made.kind === "error") failed();
            return null;
          }
          return made.value;
        }
        return { epoch: got.value.epoch, reading: got.value.domains.reading ?? 0, subscriptions: got.value.domains.subscriptions ?? 0 };
      } catch {
        failed();
        return null;
      }
    },
    fill: async (o) => {
      const waiting = o.force ? null : backedOff();
      if (waiting) return { ok: false, message: waiting };
      const built = deps.build();
      if (!built.ok) return { ok: false, message: readerBuildMessage(built.message) };
      try {
        const { client } = built.studio;
        const [reading, mentions, own] = await Promise.all([walkDown(client, { downTo: o.downTo, ...(o.maxPages ? { maxPages: o.maxPages } : {}) }), o.mentions ? client.listInboundMentions() : Promise.resolve(null), o.own ? client.listOwnReading() : Promise.resolve(null)]);
        if (reading.kind !== "ok") {
          if (reading.kind === "error") failed();
          return { ok: false, message: "message" in reading ? reading.message : readerText.listFailed };
        }
        if (!reading.value.fill.interrupted) worked();
        else failed();
        older.noteWalk(built.studio.address.origin, { count: reading.value.posts.length, next: reading.value.next, complete: reading.value.fill.ended, stopped: reading.value.fill.reached });
        const bad = reading.value.unreadable + (mentions !== null && mentions.kind === "ok" ? mentions.value.unreadable : 0);
        const note = [bad > 0 ? readerText.unreadable(bad) : "", mentions !== null && mentions.kind !== "ok" ? readerText.mentionsUnavailable : "", own !== null && own.kind !== "ok" ? readerText.ownUnavailable : ""].filter(Boolean).join(" ");
        deps.rememberPosts(reading.value.posts);
        const mentionList: InboundMention[] = mentions !== null && mentions.kind === "ok" ? mentions.value.mentions : [];
        return { ok: true, fill: reading.value.fill, data: { posts: own !== null && own.kind === "ok" ? [...reading.value.posts, ...own.value.posts] : reading.value.posts, mentions: mentionList, mentionsFetched: mentions !== null && mentions.kind === "ok", note, studioOrigin: built.studio.address.origin } };
      } catch (err) {
        failed();
        deps.warn(`reader fill failed: ${err instanceof Error ? err.message : String(err)}`);
        return { ok: false, message: readerText.loadUnreachable };
      }
    },
    load: async (onProgress, opts) => {
      const waiting = opts?.force ? null : backedOff();
      if (waiting) return { ok: false, message: waiting };
      const built = deps.build();
      if (!built.ok) return { ok: false, message: readerBuildMessage(built.message) };
      try {
        const { client } = built.studio;
        const known = opts?.known ?? null;
        const wantMentions = opts?.mentions !== false;
        // The owner's own posts (increment 8b) come from the Studio's merged list, with a whole read only: a quick look keeps the ones held.
        const wantOwn = opts?.own === true && (known === null || opts.ownAlways === true); // `ownAlways`: the digest asks on a quick read too (#424)
        const [reading, mentions, own] = await Promise.all([
          client.listReading(READER_PAGES, onProgress, { pageSize: READER_PAGE, ...(known ? { stopAfter: (rows: ReadingPost[]) => reachedKnown(rows, known) } : {}) }),
          wantMentions ? client.listInboundMentions() : Promise.resolve(null),
          wantOwn ? client.listOwnReading() : Promise.resolve(null),
        ]);
        if (reading.kind !== "ok") {
          if (reading.kind === "error") failed();
          return { ok: false, message: "message" in reading ? reading.message : readerText.listFailed };
        }
        worked();
        // The window is the newest posts; older ones come on demand (loadOlder), from where this walk ended.
        older.noteWalk(built.studio.address.origin, { count: reading.value.posts.length, next: reading.value.next ?? null, complete: reading.value.complete, stopped: reading.value.stopped });
        const bad = reading.value.unreadable + (mentions !== null && mentions.kind === "ok" ? mentions.value.unreadable : 0);
        const note = [bad > 0 ? readerText.unreadable(bad) : "", mentions !== null && mentions.kind !== "ok" ? readerText.mentionsUnavailable : "", own !== null && own.kind !== "ok" ? readerText.ownUnavailable : ""].filter(Boolean).join(" ");
        deps.rememberPosts(reading.value.posts);
        const mentionList: InboundMention[] = mentions !== null && mentions.kind === "ok" ? mentions.value.mentions : [];
        return {
          ok: true,
          data: { posts: own !== null && own.kind === "ok" ? [...reading.value.posts, ...own.value.posts] : reading.value.posts, mentions: mentionList, mentionsFetched: mentions !== null && mentions.kind === "ok", note, studioOrigin: built.studio.address.origin, incremental: reading.value.stopped, moreOlder: older.more() },
        };
      } catch (err) {
        failed();
        deps.warn(`reader load failed: ${err instanceof Error ? err.message : String(err)}`);
        return { ok: false, message: readerText.loadUnreachable };
      }
    },
  };
  // One refresh in flight: a second ask for the same thing (the Feed's Refresh while the Daily's runs, or a second tap) joins the one running and gets its answer, instead of asking the Studio again.
  const inflight = new Map<string, Promise<unknown>>();
  const once = <T,>(key: string, run: () => Promise<T>): Promise<T> => {
    const have = inflight.get(key) as Promise<T> | undefined;
    if (have) return have;
    const p = run().finally(() => void inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  return { ...service, fetchMissing: (refs) => missing.fetch(refs), missingFacts: () => missing.facts(), checkForNew: (force) => once("ask", () => service.checkForNew(force)), fill: (o) => once(`fill:${JSON.stringify(o)}`, () => service.fill(o)) };
}
