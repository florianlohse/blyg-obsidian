// The passage Reply quotes. On a phone, tapping the Reply button clears the selection before the tap arrives, so the reader remembers the last selected
// passage. It is forgotten only a while after the selection has *gone* (the caller's timer), never by the age of the last selection change: a passage
// selected, read for a few seconds and then replied to must still be quoted (Reply sent the whole post instead, 2026-12-15).
export function replyPassage(live: string, remembered: string): string {
  return live.trim() !== "" ? live : remembered;
}
