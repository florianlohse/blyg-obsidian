// What the session's shared list (readerStart.ts `memory.list`, the one the Feed starts from) becomes after the Digest's Refresh. The Digest's first fill reads the list only down to its
// window's start, so replacing the session list with it would drop what the Feed holds beyond that ("Load older" posts); the fresh rows are merged into the held ones instead (the rows
// just read win; the newest first; at most READER_KEEP).
import { heldList, noteListLoaded, type Saved } from "../ui/readerStart";
import { READER_KEEP, mergeFresh } from "../ui/readerSync";

export function noteDigestRead(list: Saved): void {
  const held = heldList();
  const sameStudio = held !== null && (held.studioOrigin === list.studioOrigin || held.studioOrigin === "" || list.studioOrigin === "");
  noteListLoaded(held && sameStudio ? { ...list, posts: mergeFresh(held.posts, list.posts, Math.max(READER_KEEP, list.posts.length)) } : list);
}
