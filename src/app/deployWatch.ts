// Watching the deploy of a commit: the panel shows "watching", then the verdict; a failure is always a notice, a success is one only when the panel is not on screen
// to say it. Moved out of main.ts unchanged in behaviour; every dependency is injected, so it is tested without Obsidian (tests/app/deployWatch.test.ts).
// The commit itself is never affected by what happens here.
import type { DeployMemory } from "./deployMemory";
import type { DeployRecord, WatchedCommit } from "./deploy";

export interface DeployWatchDeps {
  /** The setting "watch the deploy". */
  enabled: () => boolean;
  memory: DeployMemory;
  /** Poll the site's checks for this commit; null when there is nothing to report (watching off, or no verdict). Never throws. */
  watchCommit: (commit: WatchedCommit, opts: { firstDelayMs?: number }) => Promise<DeployRecord | null>;
  panelVisible: () => boolean;
  refreshPanels: () => void;
  notice: (text: string, ms: number) => void;
}

export async function watchDeploy(deps: DeployWatchDeps, commit: WatchedCommit, opts: { firstDelayMs?: number } = {}): Promise<void> {
  if (deps.enabled()) {
    deps.memory.set(commit.path, {
      phase: "watching",
      branch: commit.branch,
      ...(commit.version !== undefined ? { version: commit.version } : {}),
      ...(commit.path !== undefined ? { path: commit.path } : {}),
    });
    deps.refreshPanels();
  }
  const record = await deps.watchCommit(commit, opts);
  if (!record) {
    deps.memory.forget(commit.path);
    deps.refreshPanels();
    return;
  }
  deps.memory.set(commit.path, {
    phase: "done",
    branch: record.branch,
    ...(record.version !== undefined ? { version: record.version } : {}),
    ...(record.path !== undefined ? { path: record.path } : {}),
    kind: record.report.result.kind,
    text: record.report.text,
    attention: record.report.attention,
    at: record.at,
  });
  deps.refreshPanels();
  // A failure is always a notice (it needs attention). A success is one only when the panel is not on screen to say it:
  // my reading of "I want it in the panel" (Florian, 2026-10-07), to be confirmed.
  if (record.report.attention || !deps.panelVisible()) deps.notice(record.report.text, record.report.attention ? 30000 : 10000);
}
