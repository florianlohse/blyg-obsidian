// What the report says about this device's key in the settings file (the second transport of the Daily's sync): its size, whether a key is due and was written, and which editions it carries.
// Pure over a few reads of the sync store, so the same function serves the report and its tests.
import type { TrimStep } from "./sync/dataKey";
import type { KeyWriteResult, SyncedDigest } from "./sync/store";

export interface KeyFacts {
  /** The key's size in bytes (null: none written). */
  bytes: number | null;
  cap: number;
  /** The settings-file transport exists. Absent: yes. */
  transport?: boolean;
  /** This device holds writes of its own in the current edition, so it owes the key something to carry. Absent: yes. */
  due?: boolean;
  /** The current states did not fit the cap at the last attempt, so the key on disk is older than they are (a key written while the edition was small stays). Absent: no. */
  behind?: boolean;
  /** How far the key had to be trimmed to fit (src/digest/sync/dataKey.ts `TRIM_STEPS`); null or absent: not at all. */
  trim?: TrimStep | null;
  /** The editions the key carries (as read back from the file) and how many registers each holds. Absent: not known. */
  carries?: ReadonlyArray<{ id: number; registers: number; bytes?: number }>;
  /** The key on disk as read back (`diskAt`) against this device's newest state (`stateAt`), and what the last write attempt did and when. Absent: not known. A fact for the reader, not a check. */
  write?: { diskAt: number | null; stateAt: number | null; last: KeyWriteResult | null; at: number | null };
}

export function keyFactsOf(sync: Pick<SyncedDigest, "ownKeyBytes" | "keyWriteFacts" | "ownKeyBehind" | "ownKeyTrim" | "ownKeyCarries" | "hasKeyTransport" | "ownHolds">, cap: number, currentId: number | null): KeyFacts {
  const carries = sync.ownKeyCarries();
  return { bytes: sync.ownKeyBytes(), cap, transport: sync.hasKeyTransport(), due: currentId !== null && sync.ownHolds(currentId), behind: sync.ownKeyBehind(), trim: sync.ownKeyTrim(), ...(carries ? { carries } : {}), write: sync.keyWriteFacts() };
}
