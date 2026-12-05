// One publish or withdraw (a "write"): at most one runs at a time; the outcome is shown, what the Studio holds is marked as possibly changed, the panels redraw, and a commit
// to the GitHub repository starts the deploy watch (not awaited: the panel's buttons must not stay dead for the minutes a deploy takes). Moved out of main.ts unchanged in
// behaviour; every dependency is injected (tests/app/writeFlow.test.ts). The lock is released whatever the action does.
import type { Outcome } from "../publish/types";
import type { WatchedCommit } from "./deploy";

export interface WriteFlowDeps<E> {
  busy: () => boolean;
  setBusy: (busy: boolean) => void;
  env: () => E;
  show: (outcome: Outcome) => void;
  /** What the Studio said about the open note may be out of date now. */
  invalidateFacts: () => void;
  refreshPanels: () => void;
  /** Remember the last commit (for "look at the deploy of my last commit"). */
  rememberCommit: (commit: WatchedCommit) => void;
  /** Start watching a commit's deploy; the returned promise is not awaited. */
  watch: (commit: WatchedCommit) => Promise<void>;
  notify: (text: string, ms: number) => void;
}

export async function runWrite<E>(deps: WriteFlowDeps<E>, action: (env: E) => Promise<Outcome>): Promise<void> {
  if (deps.busy()) return void deps.notify("Another publish or withdraw is still in progress. Finish or cancel it first.", 6000);
  deps.setBusy(true);
  let outcome: Outcome;
  try {
    outcome = await action(deps.env());
  } finally {
    deps.setBusy(false);
  }
  deps.show(outcome);
  deps.invalidateFacts(); // a publish, withdraw or repost changed what the Studio holds
  deps.refreshPanels();
  const sha = outcome.commit?.sha;
  if (outcome.status !== "committed" || !outcome.commit || !sha) return;
  const commit: WatchedCommit = { branch: outcome.commit.branch, sha, path: outcome.commit.path, ...(outcome.version !== undefined ? { version: outcome.version } : {}) };
  deps.rememberCommit(commit);
  void deps.watch(commit);
}
