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

/** True when one automatic read is due: inputs are missing, the device is online, nothing else is running, and none was made within INPUT_READ_GAP_MS. */
export function inputReadDue(f: InputReadFacts): boolean {
  if (f.missing <= 0 || !f.online || f.settled) return false;
  return f.last === null || f.now - f.last >= INPUT_READ_GAP_MS || f.now < f.last;
}
