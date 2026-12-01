// Which version of each post this device has seen, and when it first saw it (decision G2): a correction is dated by the version rise this device saw, not by the post's creation date.
// A small local file in plugin storage (`digest-versions.json`), never synced: another device saw the rise at its own time. Pure functions and a small class over two ports.
import type { ReadingPost } from "../studio/reading";

export interface SeenVersion {
  /** The highest version of the post this device has seen. */
  version: number;
  /** When this device first saw that version (the device's clock). */
  firstSeenAt: number;
}
export type VersionMapData = Record<string, SeenVersion>;

/** An entry no longer in the list is dropped once it is this old (30 days). */
export const VERSION_KEEP_MS = 30 * 24 * 3600_000;

/** `map` with the versions of `posts` noted at `now`: a new post, or a higher version, takes `now`; the same or a lower version changes nothing. `changed`: whether anything was added or raised. */
export function noteVersions(map: Readonly<VersionMapData>, posts: readonly ReadingPost[], now: number): { map: VersionMapData; changed: boolean } {
  const out: VersionMapData = { ...map };
  let changed = false;
  for (const p of posts) {
    const have = out[p.remoteId];
    if (have && have.version >= p.version) continue;
    out[p.remoteId] = { version: p.version, firstSeenAt: now };
    changed = true;
  }
  return { map: out, changed };
}

/** The entries of posts that are in `posts`, or were first seen less than VERSION_KEEP_MS ago. */
export function pruneVersions(map: Readonly<VersionMapData>, posts: readonly ReadingPost[], now: number): VersionMapData {
  const here = new Set(posts.map((p) => p.remoteId));
  return Object.fromEntries(Object.entries(map).filter(([id, v]) => here.has(id) || now - v.firstSeenAt < VERSION_KEEP_MS));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A stored map read defensively: anything that is not `{ id: { version, firstSeenAt } }` with numbers is dropped. */
export function parseVersions(raw: unknown): VersionMapData {
  const out: VersionMapData = {};
  if (!isObj(raw) || !isObj(raw.v1)) return out;
  for (const [id, e] of Object.entries(raw.v1)) if (isObj(e) && typeof e.version === "number" && Number.isFinite(e.version) && typeof e.firstSeenAt === "number" && Number.isFinite(e.firstSeenAt)) out[id] = { version: e.version, firstSeenAt: e.firstSeenAt };
  return out;
}

export interface VersionPorts {
  read: () => Promise<unknown>;
  write: (text: string) => Promise<void>;
}

/** The map over its file: read once, noted from each list the Daily reads, written only when it changed. Notes are queued one after another. */
export class VersionMap {
  private data: VersionMapData | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly ports: VersionPorts, private readonly now: () => number = Date.now) {}

  /** Note the versions of `posts` and answer with the lookup the page uses. */
  note(posts: readonly ReadingPost[]): Promise<(id: string) => SeenVersion | undefined> {
    const run = this.chain.then(async () => {
      if (this.data === null) this.data = parseVersions(await this.ports.read().catch(() => null));
      const t = this.now();
      const r = noteVersions(this.data, posts, t);
      const pruned = pruneVersions(r.map, posts, t);
      const shrank = Object.keys(pruned).length !== Object.keys(r.map).length;
      this.data = pruned;
      if (r.changed || shrank) await this.ports.write(JSON.stringify({ v1: pruned })).catch(() => undefined);
      const snapshot = this.data;
      return (id: string): SeenVersion | undefined => snapshot[id];
    });
    this.chain = run.catch(() => undefined);
    return run;
  }
}
