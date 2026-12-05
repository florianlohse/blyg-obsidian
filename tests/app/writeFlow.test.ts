// One publish or withdraw (src/app/writeFlow.ts): the lock, what is told afterwards, and when a deploy is watched. Before the slice this code sat inside main.ts.
import { describe, expect, it } from "vitest";
import { runWrite, type WriteFlowDeps } from "../../src/app/writeFlow";
import type { WatchedCommit } from "../../src/app/deploy";
import type { Outcome } from "../../src/publish/types";

const committed = (over: Partial<Outcome> = {}): Outcome => ({ status: "committed", notices: ["Published."], commit: { path: "items/abc.md", message: "m", branch: "preview", sha: "abc1234" }, version: 3, ...over });

function rig(over: Partial<WriteFlowDeps<string>> = {}) {
  const r = { busy: false, busyLog: [] as boolean[], log: [] as string[], notices: [] as string[], remembered: [] as WatchedCommit[], watched: [] as WatchedCommit[], deps: undefined as unknown as WriteFlowDeps<string> };
  r.deps = {
    busy: () => r.busy, setBusy: (b) => void (r.busyLog.push(b), (r.busy = b)), env: () => "ENV",
    show: () => void r.log.push("show"), invalidateFacts: () => void r.log.push("invalidate"), refreshPanels: () => void r.log.push("refresh"),
    rememberCommit: (c) => void r.remembered.push(c), watch: async (c) => void r.watched.push(c), notify: (t) => void r.notices.push(t), ...over,
  };
  return r;
}

describe("a write", () => {
  it("runs the action with the environment, holds the lock only while it runs, then tells, marks the Studio's facts old and redraws", async () => {
    const r = rig();
    let seen = "";
    await runWrite(r.deps, async (env) => ((seen = env), r.busy ? { status: "noop" as const, notices: ["held"] } : { status: "noop" as const, notices: [] }));
    expect(seen).toBe("ENV");
    expect(r.busyLog).toEqual([true, false]);
    expect(r.log).toEqual(["show", "invalidate", "refresh"]);
  });
  it("a second write while one runs is refused with a notice and runs nothing", async () => {
    const r = rig();
    r.busy = true;
    let ran = false;
    await runWrite(r.deps, async () => ((ran = true), committed()));
    expect(ran).toBe(false);
    expect(r.notices).toEqual(["Another publish or withdraw is still in progress. Finish or cancel it first."]);
    expect(r.busyLog).toEqual([]);
  });
  it("a commit is remembered with its branch, sha, path and version, and its deploy is watched", async () => {
    const r = rig();
    await runWrite(r.deps, async () => committed());
    const expected = { branch: "preview", sha: "abc1234", path: "items/abc.md", version: 3 };
    expect(r.remembered).toEqual([expected]);
    expect(r.watched).toEqual([expected]);
  });
  it("a commit without a version (an essay or a page) carries none", async () => {
    const r = rig();
    await runWrite(r.deps, async () => committed({ version: undefined }));
    expect(r.remembered).toEqual([{ branch: "preview", sha: "abc1234", path: "items/abc.md" }]);
  });
  it("the deploy watch is not awaited: the write is done while it still runs", async () => {
    let release: () => void = () => undefined;
    const r = rig({ watch: () => new Promise<void>((res) => (release = res)) });
    await runWrite(r.deps, async () => committed());
    expect(r.log).toEqual(["show", "invalidate", "refresh"]);
    release();
  });
  it("nothing is watched unless a GitHub commit landed: not for a Studio publish, a refusal, a failure, or a commit with no sha", async () => {
    const outcomes: Outcome[] = [
      { status: "published", notices: ["Live."] }, { status: "refused", notices: ["No."] }, { status: "failed", notices: ["Down."] },
      committed({ commit: { path: "p", message: "m", branch: "main" } }),
    ];
    for (const outcome of outcomes) {
      const r = rig();
      await runWrite(r.deps, async () => outcome);
      expect(r.remembered).toEqual([]);
      expect(r.watched).toEqual([]);
      expect(r.log).toEqual(["show", "invalidate", "refresh"]);
    }
  });
  it("the lock is released and nothing is told when the action throws", async () => {
    const r = rig();
    await expect(runWrite(r.deps, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(r.busy).toBe(false);
    expect(r.log).toEqual([]);
  });
});
