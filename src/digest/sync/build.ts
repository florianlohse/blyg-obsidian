// The plugin build a device runs (its version string, e.g. "1.1.2-dev.21" or "1.1.2"), compared so the report can mark a device on an older one. Pure.

const RE = /^(\d+)\.(\d+)\.(\d+)(?:-dev\.(\d+))?$/;

/** The parts of a build string, or null when it is not one of ours. A release has no `dev` part and sorts above every dev build of the same x.y.z. */
function parts(b: string): [number, number, number, number] | null {
  const m = RE.exec(b);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? Infinity : Number(m[4])] : null;
}

/** True when `build` is known to be below `than`. Either one unparseable: false (not known to be older). */
export function isOlderBuild(build: string | null, than: string | null): boolean {
  const a = build === null ? null : parts(build);
  const b = than === null ? null : parts(than);
  if (!a || !b) return false;
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number);
  return false;
}
