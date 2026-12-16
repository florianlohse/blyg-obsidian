// #245: a reply that is in the edition may answer a post from before the edition's window. The Daily then shows that parent as "Earlier" context under the reply: a quiet line with the
// parent's first words, so the reply is not read blind. Only an explicit parent counts (the reply's own `stubTarget`: the same origin and the same id, like "In response to"); a post that
// merely looks alike never does, and a parent the reader does not hold gets no line. Pure; the parent is not part of the edition (it is not counted, listed or put in the order Next walks).
import type { ReadingPost } from "../studio/reading";
import { targetOf } from "../ui/readerInResponse";
import { postTime } from "./cluster";
import { effectiveTime } from "./windowRule";

/** The held parent of `reply` when it lies before `since` (the edition's start); else null. `byCreated`: the edition's window follows the creation date. */
export function earlierParent(reply: ReadingPost, held: readonly ReadingPost[], since: number, byCreated: boolean): ReadingPost | null {
  const t = reply.stubTarget;
  if (!reply.isReply || !t || typeof t.origin !== "string" || typeof t.id !== "string") return null; // posts from older caches may carry half a target
  const parent = targetOf(reply, [...held]);
  if (parent === null || parent.withdrawn) return null;
  const at = byCreated ? effectiveTime(parent) : postTime(parent);
  return at > 0 && at < since ? parent : null;
}
