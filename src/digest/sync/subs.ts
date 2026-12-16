// The subscription table of an edition (reader sync phase 4). A post id alone does not say where to fetch it; the Studio's address for a post is (subscription id, post id). Each device writes ONE register,
// `subs/<device>`, for the posts it held: a table `{ s: [subscription ids], m: { post id: index into s } }`, so a subscription id (about 26 characters) is written once however many posts it holds.
// A device only ever writes its own register, so two devices never overwrite each other's entries; every device reads all of them and takes the union. Ids only, never a post body.
import type { EdState } from "./state";

export const SUBS_PREFIX = "subs/";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const ID_RE = /^[A-Za-z0-9_.~-]{1,100}$/;

export interface SubsTable {
  s: string[];
  m: Record<string, number>;
}

/** The compact form of a post-to-subscription map. */
export function toTable(map: Readonly<Record<string, string>>): SubsTable {
  const s = [...new Set(Object.values(map))].sort();
  const at = new Map(s.map((x, i) => [x, i]));
  return { s, m: Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, sub]) => [id, at.get(sub) as number])) };
}

/** A table read from a register, defensively: an entry that does not parse is dropped, a value of the wrong shape is empty. */
export function fromTable(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v) || !Array.isArray(v.s) || !isObj(v.m)) return out;
  const s = v.s.map((x) => (typeof x === "string" && ID_RE.test(x) ? x : null));
  for (const [id, i] of Object.entries(v.m)) {
    const sub = typeof i === "number" ? s[i] : null;
    if (sub) out[id] = sub;
  }
  return out;
}

/** This device's own entries. */
export const ownSubs = (own: EdState): Record<string, string> => fromTable(own.regs[`${SUBS_PREFIX}${own.device}`]?.v);

/** The union of every device's table in a joined state (a post two devices name under different subscriptions cannot happen: the id belongs to one; the larger device id wins a tie). */
export function unionSubs(j: EdState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, r] of Object.entries(j.regs).sort(([a], [b]) => (a < b ? -1 : 1))) if (k.startsWith(SUBS_PREFIX)) Object.assign(out, fromTable(r.v));
  return out;
}
