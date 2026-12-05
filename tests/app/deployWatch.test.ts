// Watching a deploy, path by path (src/app/deployWatch.ts). The polling itself is tests/app/deploy.test.ts; this covers what the panel and the notices are told.
import { describe, expect, it } from "vitest";
import { watchDeploy, type DeployWatchDeps } from "../../src/app/deployWatch";
import { createDeployMemory } from "../../src/app/deployMemory";
import type { DeployRecord, WatchedCommit } from "../../src/app/deploy";

const COMMIT: WatchedCommit = { branch: "preview", sha: "abc1234", version: 3, path: "items/abc.md" };
const record = (over: { attention?: boolean; kind?: string; text?: string } = {}): DeployRecord =>
  ({ ...COMMIT, at: new Date("2026-12-05T10:00:00Z"), report: { result: { kind: over.kind ?? "deployed" }, text: over.text ?? "Deployed.", attention: over.attention ?? false } }) as unknown as DeployRecord;

function rig(over: Partial<DeployWatchDeps> = {}) {
  const r = { enabled: true, visible: true, refreshed: 0, notices: [] as Array<[string, number]>, seen: [] as unknown[], asked: [] as Array<{ commit: WatchedCommit; opts: unknown }>, memory: createDeployMemory(), deps: undefined as unknown as DeployWatchDeps };
  r.deps = {
    enabled: () => r.enabled,
    memory: r.memory,
    watchCommit: async (commit, opts) => (r.asked.push({ commit, opts }), (r.seen.push(r.memory.get(commit.path)), record())),
    panelVisible: () => r.visible,
    refreshPanels: () => void r.refreshed++,
    notice: (text, ms) => void r.notices.push([text, ms]),
    ...over,
  };
  return r;
}

describe("watching a deploy", () => {
  it("shows 'watching' while it polls, then the verdict, and redraws the panels at both points", async () => {
    const r = rig();
    await watchDeploy(r.deps, COMMIT);
    expect(r.seen).toEqual([{ phase: "watching", branch: "preview", version: 3, path: "items/abc.md" }]);
    expect(r.memory.get(COMMIT.path)).toMatchObject({ phase: "done", branch: "preview", version: 3, path: "items/abc.md", kind: "deployed", text: "Deployed.", attention: false });
    expect(r.refreshed).toBe(2);
  });
  it("passes the first delay on to the poll", async () => {
    const r = rig();
    await watchDeploy(r.deps, COMMIT, { firstDelayMs: 0 });
    expect(r.asked[0]?.opts).toEqual({ firstDelayMs: 0 });
  });
  it("watching off: no 'watching' line is drawn, and with nothing to report the memory stays clear", async () => {
    const r = rig({ watchCommit: async () => null });
    r.enabled = false;
    await watchDeploy(r.deps, COMMIT);
    expect(r.memory.get(COMMIT.path)).toBeNull();
    expect(r.refreshed).toBe(1); // the redraw after forgetting
  });
  it("no verdict: the 'watching' line is taken back", async () => {
    const r = rig({ watchCommit: async () => null });
    await watchDeploy(r.deps, COMMIT);
    expect(r.memory.get(COMMIT.path)).toBeNull();
    expect(r.notices).toEqual([]);
    expect(r.refreshed).toBe(2);
  });
  it("a commit without a version or path leaves those fields out of the line", async () => {
    const r = rig();
    await watchDeploy(r.deps, { branch: "main", sha: "x" });
    expect(r.seen).toEqual([{ phase: "watching", branch: "main" }]);
  });
  it("a success with the panel on screen is not a notice", async () => {
    const r = rig();
    await watchDeploy(r.deps, COMMIT);
    expect(r.notices).toEqual([]);
  });
  it("a success with the panel not on screen is a ten-second notice", async () => {
    const r = rig();
    r.visible = false;
    await watchDeploy(r.deps, COMMIT);
    expect(r.notices).toEqual([["Deployed.", 10000]]);
  });
  it("a failure is always a thirty-second notice, panel or not", async () => {
    for (const visible of [true, false]) {
      const r = rig({ watchCommit: async () => record({ attention: true, kind: "failed", text: "Checks failed." }) });
      r.visible = visible;
      await watchDeploy(r.deps, COMMIT);
      expect(r.notices).toEqual([["Checks failed.", 30000]]);
      expect(r.memory.get(COMMIT.path)).toMatchObject({ kind: "failed", attention: true });
    }
  });
});
