// The second transport of the Daily's sync (DG20): this device's editions inside the plugin's data.json, which Obsidian Sync carries (extra files of the plugin folder were not
// seen on the other device). Each device writes ONLY its own top-level key `digestSync_<deviceId>` (never one shared key: two devices writing one key would conflict) and reads all
// the others. Pure functions here; the file access is in dataPort.ts and src/app/dataUpdater.ts, which never lets a write drop a foreign key. Plugin storage only: no token,
// key or post body is ever put into the payload (it is built from the join's own fields by name, below).
import { EDITIONS_KEPT } from "../edition";
import { parseState, type EdState } from "./state";

export const KEY_PREFIX = "digestSync_";
/** How many editions (cutoffs) a device keeps in its key: the current one. The key is the handover that lets another device adopt the edition instead of making its own; older editions stay in this device's own files. */
export const KEY_EDITIONS = 1;
/** The most a device's key may hold, in bytes of JSON. A bigger one is thinned (below), never written whole. */
export const MAX_KEY_BYTES = 200_000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const keyOf = (device: string): string => `${KEY_PREFIX}${device}`;
export const isSyncKey = (k: string): boolean => k.startsWith(KEY_PREFIX);

/** How many local days of cost this device keeps in its key (a bit more than two months, so a whole calendar month is always covered). */
export const COST_DAYS = 62;
/** The cost register: the estimated dollars this device's AI writes cost on each local day ("YYYY-MM-DD"). Numbers only, no text of any post. */
export type CostRegister = Record<string, number>;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** The newest `COST_DAYS` days of a register, as a fresh object built field by field. */
export function boundCost(reg: CostRegister): CostRegister {
  return Object.fromEntries(Object.entries(reg).filter(([d, n]) => DAY_RE.test(d) && Number.isFinite(n) && n > 0).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, COST_DAYS).map(([d, n]) => [d, round6(n)]));
}

/** A register read from data.json: undefined (a key of an older version) is an empty register; anything that is not a plain object of day -> non-negative number is null (unreadable: the total is then not shown). */
export function parseCost(raw: unknown): CostRegister | null {
  if (raw === undefined) return {};
  if (!isObj(raw)) return null;
  const out: CostRegister = {};
  for (const [d, n] of Object.entries(raw)) {
    if (!DAY_RE.test(d) || typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    out[d] = n;
  }
  return boundCost(out);
}

export interface KeyPayload {
  v: 1;
  device: string;
  /** The writer's clock when it last changed. */
  at: number;
  editions: EdState[];
  /** The cost register of this device (absent while it is empty). */
  cost?: CostRegister;
  /** The plugin build that wrote this key (its version string); absent in a key of an older build. Lets the report say which devices still run an older one. */
  build?: string;
}

const BUILD_RE = /^[0-9A-Za-z.+-]{1,40}$/;
/** A build string as read from a key: only a plain version-like string; anything else is "unknown" (null). */
export const parseBuild = (raw: unknown): string | null => (typeof raw === "string" && BUILD_RE.test(raw) ? raw : null);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A copy that carries only the fields the join knows (by name), so nothing else can ride along into the synced file. */
const strip = (s: EdState): EdState => ({ v: 2, id: s.id, device: s.device, label: "", at: s.at, ...(s.created ? { created: { at: s.created.at, d: s.created.d } } : {}), posts: { ...s.posts }, regs: { ...s.regs }, clock: s.clock });

const without = (s: EdState, drop: (k: string) => boolean): EdState => ({ ...s, regs: Object.fromEntries(Object.entries(s.regs).filter(([k]) => !drop(k))) });

/** The steps the key gives up, in order, when an edition is over the limit: cheapest to lose first. Each step includes the ones before it. */
export const TRIM_STEPS = ["cache", "lines", "placement", "singles", "marker"] as const;
export type TrimStep = (typeof TRIM_STEPS)[number];

const isStr = (v: unknown): v is string => typeof v === "string";

/**
 * `s` with everything up to and including `step` given up (a copy; `s` is not changed):
 *   cache      the section cache (`sx/`): another device sorts again if it ever needs it;
 *   lines      the single posts' lines and the sections' bylines (`pLine/`, `about/`): backfilled by a later write;
 *   placement  the subscription table (`subs/`: a device then fetches a missing post by listing, as before) and the single posts' sections and groups (`pSec/`, `pGrp/`, `gLine/`): they show in the Mixed bag until the device has the full state;
 *   singles    the single posts themselves (their `place/` and first-seen time): the adopting device finds them in its own list; only stories and their members stay;
 *   marker     the stories and their texts too: what stays says that the edition exists (its id, creator, window rule, order, usage) and that its one automatic attempt was made (`auto`) and who
 *              holds the write (`lock`), so no other device makes its own edition or pays for the texts again.
 */
export function trimState(s: EdState, step: TrimStep): EdState {
  const at = TRIM_STEPS.indexOf(step) + 1;
  let regs = { ...s.regs };
  let posts = { ...s.posts };
  const drop = (test: (k: string) => boolean): void => void (regs = Object.fromEntries(Object.entries(regs).filter(([k]) => !test(k))));
  if (at >= 1) drop((k) => k.startsWith("sx/"));
  if (at >= 2) drop((k) => k.startsWith("pLine/") || k.startsWith("about/"));
  if (at >= 3) drop((k) => k.startsWith("subs/") || k.startsWith("pSec/") || k.startsWith("pGrp/") || k.startsWith("gLine/"));
  if (at >= 4) {
    const stories = new Set(Object.keys(regs).filter((k) => k.startsWith("story/")).map((k) => k.slice(6)));
    const member = (id: string): boolean => {
      const to = regs[`place/${id}`]?.v;
      return isStr(to) && stories.has(to);
    };
    posts = Object.fromEntries(Object.entries(posts).filter(([id]) => member(id)));
    drop((k) => k.startsWith("place/") && !member(k.slice(6)));
  }
  if (at >= 5) {
    posts = {};
    drop((k) => k !== "win" && k !== "editor" && k !== "order" && k !== "auto" && k !== "lock" && !k.startsWith("usage/"));
  }
  return { ...s, posts, regs };
}

/**
 * This device's key: the newest `KEY_EDITIONS` edition(s) it holds, within `cap` (`MAX_KEY_BYTES`). The day-switcher record (`hist`) is never in it: it serves browsing old days and stays in this
 * device's own files. An edition over the limit is trimmed step by step (`TRIM_STEPS`), only as far as needed; `trim` says how far (null: not at all). The story texts are kept until the last
 * step, the marker. null: even the marker does not fit (nothing to carry, or a limit below a few hundred bytes); the folder files still carry the edition.
 */
export function buildPayload(own: readonly EdState[], device: string, cost: CostRegister = {}, cap: number = MAX_KEY_BYTES, build?: string): { payload: KeyPayload; bytes: number; trim: TrimStep | null } | null {
  const newest = [...own].filter((s) => s.device === device).sort((a, b) => b.id - a.id).slice(0, KEY_EDITIONS).map(strip).map((s) => without(s, (k) => k === "hist"));
  if (newest.length === 0) return null;
  const reg = boundCost(cost);
  const make = (eds: EdState[]): KeyPayload => ({ v: 1, device, at: Math.max(...eds.map((e) => e.at)), editions: eds, ...(Object.keys(reg).length > 0 ? { cost: reg } : {}), ...(build !== undefined && parseBuild(build) !== null ? { build } : {}) });
  const size = (p: KeyPayload): number => JSON.stringify(p).length;
  for (const step of [null, ...TRIM_STEPS]) {
    const eds = step === null ? newest : newest.map((s) => trimState(s, step));
    const payload = make(eds);
    if (size(payload) <= cap) return { payload, bytes: size(payload), trim: step };
  }
  return null;
}

export interface KeyRead {
  device: string;
  at: number;
  bytes: number;
  states: EdState[];
  /** The size in bytes of each edition in `states` (JSON as stored), same order. */
  editionBytes: number[];
  /** This device's cost register; null when the key holds one that cannot be read. */
  cost: CostRegister | null;
  /** The plugin build that wrote the key; null: the key does not say (a key of an older build). */
  build: string | null;
}

/** Every device's key found in the parsed data.json (this device's too). Keys that do not parse are ignored here (and kept untouched when writing). */
export function readKeys(data: Record<string, unknown>): KeyRead[] {
  const out: KeyRead[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (!isSyncKey(k) || !isObj(v) || v.v !== 1 || typeof v.device !== "string" || !ID_RE.test(v.device) || k !== keyOf(v.device) || !Array.isArray(v.editions)) continue;
    const states: EdState[] = [];
    const editionBytes: number[] = [];
    for (const e of v.editions.slice(0, EDITIONS_KEPT)) {
      const text = JSON.stringify(e);
      const st = parseState(text);
      if (st && st.device === v.device) {
        states.push(st);
        editionBytes.push(text.length);
      }
    }
    out.push({ device: v.device, at: typeof v.at === "number" && Number.isFinite(v.at) ? v.at : 0, bytes: JSON.stringify(v).length, states, editionBytes, cost: parseCost(v.cost), build: parseBuild(v.build) });
  }
  return out;
}

/** `next` with every sync key of `disk` put back as found, except `own` (the one key a caller is allowed to change). A key the change removed or edited comes back. */
export function keepForeign(disk: Record<string, unknown>, next: Record<string, unknown>, own: string | null): Record<string, unknown> {
  const out = { ...next };
  for (const k of Object.keys(disk)) if (isSyncKey(k) && k !== own) out[k] = disk[k];
  return out;
}
