// An edition adopted from another device can name posts this device does not hold (the other device saw them after this one's saved list was written). Opening the Daily reads only the saved
// list, so those posts stayed missing until the person pressed Refresh. The recovery is one automatic list read, the same one Refresh makes, and nothing else: no AI request, no loop.

/** After an automatic read, no other one for this long (the page is reopened often; a read that could not bring the post must not be repeated at every return from the Feed). */
export const INPUT_READ_GAP_MS = 10 * 60_000;

export interface InputReadFacts {
  /** Posts the edition's record names that this device does not hold. */
  missing: number;
  /** The device can reach the network (false: no read is tried). */
  online: boolean;
  /** A Refresh already answered on this page, or a read or a write is running. */
  settled: boolean;
  /** When the last automatic read started in this session (null: none). */
  last: number | null;
  now: number;
}

export interface NewEditionFacts {
  /** The AI layer is on, "Write the digest automatically" is on and consent is recorded: the only case in which the page updates itself on open. */
  autoOn: boolean;
  /** The edition the page shows is the current one (not an earlier edition being read). */
  current: boolean;
  /** The edition's cutoff (its id, ms); null: no edition. */
  edition: number | null;
  /** When the saved list this page was made from was written (ms). */
  savedAt: number | null;
  online: boolean;
  /** A Refresh already answered on this page, or a read or a write is running. */
  settled: boolean;
  /** The edition for which an automatic update on open was made in this session (null: none). */
  doneFor: number | null;
}

/**
 * #426: a new edition begins at its cutoff, but the saved list is from the evening before, so the page opens on yesterday's posts and has nothing to write (no stories, so nothing is "due"). With
 * "Write the digest automatically" on, that first morning open is the moment the person expects the edition to write itself: one update, the Refresh's own (fetch, group, write what is missing
 * by the automatic-write rules), once per edition and session. With the setting off nothing changes: an update stays a tap.
 */
export function newEditionReadDue(f: NewEditionFacts): boolean {
  if (!f.autoOn || !f.current || f.edition === null || f.savedAt === null || !f.online || f.settled) return false;
  return f.savedAt < f.edition && f.doneFor !== f.edition;
}

/** True when one automatic read is due: inputs are missing, the device is online, nothing else is running, and none was made within INPUT_READ_GAP_MS. */
export function inputReadDue(f: InputReadFacts): boolean {
  if (f.missing <= 0 || !f.online || f.settled) return false;
  return f.last === null || f.now - f.last >= INPUT_READ_GAP_MS || f.now < f.last;
}
