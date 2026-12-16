// "A newer Studio is available" (#277): a muted line in Settings, shown only when the Studio itself says it has seen a newer release than the one it runs.
// Pure (the platform part is app/studioUpdateHint.ts). What the plugin knows is the running version (the manifest's `generator`) and `GET /update-state`'s `updateLatestSeen`; anything it cannot read
// as a plain `x.y.z` gives no hint, never a guess.

import type { StudioClient } from "./client";
import { studioVersionVerdict } from "./version";

export interface StudioUpdateState {
  /** The newest release the Studio has seen (`updateLatestSeen`), as the Studio wrote it. */
  latestSeen: string | null;
  /** When the Studio last looked (`updateCheckedAt`). */
  checkedAt: string | null;
}

const triple = (v: string): [number, number, number] | null => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** The line to show, or null: the Studio gave no state, the versions are not readable, or the Studio is up to date. */
export function updateHint(running: string | null, state: StudioUpdateState | null): string | null {
  if (running === null || state === null || state.latestSeen === null) return null;
  const a = triple(running);
  const b = triple(state.latestSeen);
  if (a === null || b === null) return null;
  for (let i = 0; i < 3; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    if (y > x) return `A newer Studio is available: ${b.join(".")} (yours: ${a.join(".")}). Update it from your Studio's deploy workflow.`;
    if (y < x) return null;
  }
  return null;
}

/** The hint for a client (pure of the platform; tests pass a fake client). */
export async function studioUpdateHintFor(client: Pick<StudioClient, "manifest" | "updateState">): Promise<string | null> {
  const manifest = await client.manifest();
  if (manifest.kind !== "ok") return null;
  const verdict = studioVersionVerdict(manifest.value.generator);
  if (verdict.kind !== "stock") return null;
  const state = await client.updateState();
  return state.kind === "ok" ? updateHint(verdict.version, state.value) : null;
}

