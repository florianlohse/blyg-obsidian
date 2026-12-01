// What the session's shared list (readerStart.ts `memory.list`, the one the Feed starts from) becomes after the Digest's Refresh.
import { noteListLoaded, type Saved } from "../ui/readerStart";

export function noteDigestRead(list: Saved): void {
  noteListLoaded(list);
}
