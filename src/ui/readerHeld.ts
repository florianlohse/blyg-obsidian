// Whether the Studio holds a post, kept current at the natural moments (#323, #329): after a follow, when a flagged post is opened again, when the list has it.
// Kept out of ReaderView.ts (its size is capped). One request per moment, never a timer.
import type { ReadingPost } from "../studio/reading";

export interface HeldHost {
  /** The id of the subscription that reads this post's blyg now (one peek); null when none, or when that cannot be told. Absent: not asked. */
  subscriptionOf?(origin: string, remoteId: string): Promise<string | null>;
  isImported(p: ReadingPost): Promise<boolean | null>;
}

/** After a follow went through: the post as the Studio reads it now, and whether it has imported it (false: pending, Reply stays off). Null: nothing new is known. */
export async function adoptFollow(host: HeldHost, p: ReadingPost): Promise<{ post: ReadingPost; imported: boolean | null } | null> {
  if (p.subscriptionId !== "" || p.origin === null || p.origin === "" || !host.subscriptionOf) return null;
  let id: string | null = null;
  try { id = await host.subscriptionOf(p.origin, p.remoteId); } catch { /* not known now */ }
  if (id === null || id === "") return null;
  const post = { ...p, subscriptionId: id };
  return { post, imported: await host.isImported(post).catch(() => null) };
}

/** A post flagged "not fetched" is fetched as far as the reader can tell once the list holds it. */
export const isFetched = (flagged: boolean, inList: boolean): boolean => !flagged || inList;

/** Opening a post asks again once for a flagged one (a post the Studio imported since stops being flagged); an unflagged or never checked one keeps the one-time check. */
export const recheckDue = (flagged: boolean, checkedAt: number | undefined, now: number, quietMs = 20000): boolean => checkedAt === undefined || (flagged && now - checkedAt >= quietMs);

/** The reader's memory of what it learned: flagged posts, when each was last asked about, and the mentions' posts. Updated once after a follow; returns the post to show. */
export async function settleFollow(host: HeldHost, p: ReadingPost, key: (p: ReadingPost) => string, mem: { notFetched: Set<string>; checked: Map<string, number>; mentions: Map<string, { post: ReadingPost | null }>; dropFailure?: () => void }): Promise<ReadingPost | null> {
  const got = await adoptFollow(host, p);
  if (!got) return null;
  mem.dropFailure?.(); // a read mark refused while the post had no subscription ("your token cannot mark…") no longer holds
  for (const i of mem.mentions.values()) if (i.post && key(i.post) === key(p)) i.post = got.post;
  mem.checked.set(key(got.post), Date.now());
  if (got.imported === false) mem.notFetched.add(key(got.post)); else mem.notFetched.delete(key(got.post));
  return got.post;
}

/** Take an answer of `isImported` into the flagged set; true when the flag changed (the header is drawn again). */
export function settleCheck(held: boolean | null, key: string, notFetched: Set<string>): boolean {
  if (held === null) return false;
  if (held) return notFetched.delete(key);
  if (notFetched.has(key)) return false;
  notFetched.add(key);
  return true;
}
