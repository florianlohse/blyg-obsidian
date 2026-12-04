// Is CI green on the commit a dev build would be made from? Used by dev-build.yml, which starts when CI has finished on main.
// It reads the REQUIRED jobs of that CI run, not the run's own conclusion: the newest-Obsidian leg is advisory and has no continue-on-error, so a red advisory leg turns the run red
// without blocking a merge, and must not block a dev build either. Reads JSON lines ({"name","conclusion"}) on stdin; prints the problem and exits 1 unless every required job succeeded.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The required checks that run in ci.yml on a push to main (the others of the ruleset run on pull requests). Keep in step with the ruleset and ci.yml job names. */
export const REQUIRED_CI_JOBS = ["check", "e2e (pinned)", "e2e (newest)", "obsidian-smoke", "obsidian-ui"];

/** @param {{name: string, conclusion: string | null}[]} jobs @param {string[]} [required] @returns {{ok: boolean, problems: string[]}} */
export function requiredJobsGreen(jobs, required = REQUIRED_CI_JOBS) {
  const problems = [];
  for (const name of required) {
    const found = jobs.filter((j) => j.name === name);
    if (found.length === 0) problems.push(`${name}: did not run`);
    else if (!found.every((j) => j.conclusion === "success")) problems.push(`${name}: ${found.map((j) => j.conclusion ?? "not finished").join(", ")}`);
  }
  return { ok: problems.length === 0, problems };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const jobs = readFileSync(0, "utf8").split("\n").map((l) => l.trim()).filter((l) => l !== "").map((l) => JSON.parse(l));
  const r = requiredJobsGreen(jobs);
  if (r.ok) console.log("CI is green on every required job.");
  else { console.log(r.problems.join("\n")); process.exit(1); }
}
