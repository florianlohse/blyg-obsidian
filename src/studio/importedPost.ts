// A reading row built from the Studio's answer for ONE imported post (`GET /imports/{sub}/{id}`), for a post the edition names and this device does not hold (reader sync phase 4).
// The answer carries everything a row of the reading list has except the blyg's name and address (they come from the subscription) and the read mark (unknown here: `readVersion` is null,
// so the post shows as unread; it is never shown as read by guess). A tombstone is a withdrawn post.
import { readReadingPost, type ReadingPost } from "./reading";

export function postFromImported(row: Record<string, unknown>, subscriptionId: string, sub: { title: string; origin: string | null }): ReadingPost | null {
  return readReadingPost({ ...row, subscriptionId, subscriptionTitle: sub.title, origin: sub.origin, withdrawn: row.state === "tombstone", readVersion: null });
}
