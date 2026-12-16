// #275: where an `@` in a line starts a handle the person may be typing. Pure. An "@" counts only at the start of the line or after a space or an opening bracket or quote, so an
// e-mail address (name@host) and a handle already in the middle of a word never trigger the list. What follows must be handle characters only.
const BEFORE = /(^|[\s([{"'“‘])@([A-Za-z0-9_-]{0,39})$/;

export interface MentionTrigger {
  /** The column of the "@". */
  at: number;
  /** What was typed after the "@" (may be empty). */
  query: string;
}

export function mentionTrigger(line: string, ch: number): MentionTrigger | null {
  const m = BEFORE.exec(line.slice(0, ch));
  if (!m) return null;
  const query = m[2] ?? "";
  return { at: ch - query.length - 1, query };
}
