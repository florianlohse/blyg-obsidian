// A running device adopts the settings Obsidian Sync brought in (data.json changed by another device) without a restart.
//
// Three-way: `base` is what this device last loaded or saved, `local` is what is in memory now, `disk` is what data.json says. A value this device
// changed since `base` stays (the edit is not lost); every other value follows the disk. Nothing is written here: the adoption only reads, so two
// devices cannot echo each other's files back and forth. Secrets are not in the settings (the keychain holds them by name), so they are untouched.
// `keepLocal` paths are never adopted live (the paid-write switches of the Daily): they change on this device only when it restarts or the person edits them.
export interface SettingsAdopterDeps<S> {
  /** The raw content of data.json (the plugin's own loader). */
  read(): Promise<unknown>;
  /** The plugin's own migration (settings/migrate.ts). */
  migrate(raw: unknown): { settings: S; fromNewerVersion: boolean };
  current(): S;
  /** Replace the in-memory settings with the merged result and refresh whatever shows them. */
  apply(merged: S): void;
  keepLocal: readonly string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function merge(base: unknown, local: unknown, disk: unknown, path: string, keep: readonly string[]): unknown {
  if (keep.includes(path)) return local;
  if (isObj(local) && isObj(disk)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(disk), ...Object.keys(local)])) {
      const p = path === "" ? k : `${path}.${k}`;
      const v = merge(b[k], local[k], disk[k], p, keep);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return same(base, local) ? disk : local; // unchanged here: the disk wins; edited here: the local value stays
}

export function createSettingsAdopter<S>(deps: SettingsAdopterDeps<S>): { remember(): void; adopt(): Promise<boolean> } {
  let base: unknown = null;
  return {
    /** Call after every load and save: this is what "unchanged on this device" is measured against. */
    remember() {
      base = clone(deps.current());
    },
    async adopt() {
      let loaded: { settings: S; fromNewerVersion: boolean };
      try {
        loaded = deps.migrate(await deps.read());
      } catch {
        return false; // a file that cannot be read or understood changes nothing
      }
      if (loaded.fromNewerVersion) return false;
      const local = deps.current();
      const merged = merge(base, local, loaded.settings, "", deps.keepLocal) as S;
      if (same(merged, local)) {
        base = clone(local);
        return false;
      }
      base = clone(loaded.settings); // what the disk says is now what this device has seen
      deps.apply(merged);
      return true;
    },
  };
}

/** What the adopter needs from the plugin (main.ts), kept here so main.ts stays small. */
export interface AdoptHost<S> {
  settings: S;
  loadData(): Promise<unknown>;
  afterAdopt(): void;
}

export function adoptFromDisk<S>(host: AdoptHost<S>, migrate: (raw: unknown) => { settings: S; fromNewerVersion: boolean }) {
  return createSettingsAdopter<S>({
    read: () => host.loadData(),
    migrate,
    current: () => host.settings,
    keepLocal: ["digest.useAi", "digest.autoWrite"],
    apply: (merged) => {
      host.settings = merged;
      host.afterAdopt();
    },
  });
}
