import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { clean, renderNotes, section } from "../../scripts/dev-notes.mjs";
import { REQUIRED_CI_JOBS, requiredJobsGreen } from "../../scripts/dev-ci-gate.mjs";

const A = "a".repeat(40), B = "b".repeat(40), C = "c".repeat(40), D = "d".repeat(40), E = "e".repeat(40);
type Pr = { number: number; title: string; body: string | null; merged: boolean; base: string };
const pr = (number: number, title: string, body: string | null = "## User-facing note\n\nnone\n\n## Device steps\n\nnone: covered by tests\n", merged = true, base = "main"): Pr => ({ number, title, body, merged, base });
function notes(opts: { last?: string; ancestor?: boolean; commits?: { sha: string; subject: string }[]; prs?: Record<string, Pr[]> }) {
  return renderNotes({
    sourceSha: E, lastSha: opts.last ?? A, repo: "o/r",
    ancestor: () => opts.ancestor ?? true, log: () => opts.commits ?? [], prsFor: (sha) => opts.prs?.[sha] ?? [],
  });
}

describe("dev-notes: the release notes of a dev build", () => {
  it("the first line is exactly the marker the next gate parses, whatever follows", () => {
    for (const n of [notes({}), notes({ last: "" }), notes({ ancestor: false }), notes({ commits: [{ sha: B, subject: "x" }], prs: { [B]: [pr(1, "t")] } })]) {
      expect(n.split("\n")[0]).toBe(`Source commit: ${E}`);
      expect(/^Source commit: ([0-9a-f]{40})$/m.exec(n)?.[1]).toBe(E);
    }
  });

  it("a single merge: its number, title, public note and device steps", () => {
    const body = "## What and why\n\nx\n\n## User-facing note\n\nThe Daily groups posts.\n\n## Device steps\n\nOpen the Daily on the phone.\n\n## Feature flag\n\ncore";
    const n = notes({ commits: [{ sha: B, subject: "Merge pull request #7" }], prs: { [B]: [pr(7, "Daily groups", body)] } });
    expect(n).toContain("[PR 7](https://github.com/o/r/pull/7) Daily groups");
    expect(n).toContain("Note: The Daily groups posts.");
    expect(n).toContain("Device: Open the Daily on the phone.");
    expect(n).not.toContain("Feature flag");
  });

  it("several merges since the previous build (a skipped build in between): all of them, oldest first, one line each", () => {
    const n = notes({ commits: [{ sha: B, subject: "m" }, { sha: C, subject: "m" }, { sha: D, subject: "m" }], prs: { [B]: [pr(1, "one")], [C]: [pr(2, "two")], [D]: [pr(3, "three")] } });
    expect(n.indexOf("PR 1")).toBeLessThan(n.indexOf("PR 2"));
    expect(n.indexOf("PR 2")).toBeLessThan(n.indexOf("PR 3"));
    expect(n).toContain(`since the previous dev build (source ${A.slice(0, 7)})`);
  });

  it("a pull request behind several commits (rebase merge) is listed once; one that is not merged or not into main is not listed", () => {
    const n = notes({ commits: [{ sha: B, subject: "a" }, { sha: C, subject: "b" }], prs: { [B]: [pr(5, "five")], [C]: [pr(5, "five"), pr(6, "open", null, false), pr(9, "other base", null, true, "dev")] } });
    expect((n.match(/PR 5/g) ?? []).length).toBe(1);
    expect(n).not.toContain("PR 6");
    expect(n).not.toContain("PR 9");
    // a commit whose only pull requests do not qualify is reported as having none
    expect(notes({ commits: [{ sha: B, subject: "direct" }], prs: { [B]: [pr(6, "open", null, false)] } })).toContain(`commit ${B.slice(0, 7)} (no pull request): direct`);
  });

  it("a commit that came in without a pull request is named, not silently dropped", () => {
    expect(notes({ commits: [{ sha: B, subject: "Fix a typo" }] })).toContain(`- commit ${B.slice(0, 7)} (no pull request): Fix a typo`);
  });

  it("a missing marker (no earlier build) or a non-ancestor gives no change list and says why; history is never guessed", () => {
    const first = notes({ last: "" });
    expect(first).toContain("no earlier dev build to compare with");
    expect(first).not.toContain("[PR");
    const bad = notes({ ancestor: false, commits: [{ sha: B, subject: "x" }], prs: { [B]: [pr(1, "one")] } });
    expect(bad).toContain("is not an ancestor");
    expect(bad).not.toContain("[PR");
  });

  it("nothing merged: says so", () => {
    expect(notes({})).toContain("none (a manual run, or nothing merged)");
  });

  it("pull request text is data: multi-line bodies with shell metacharacters, mentions, links, HTML, images and issue references are flattened and defanged", () => {
    const body = "## User-facing note\n\n$(rm -rf /) `id` ; | & > /etc/passwd\n@octocat please look [click](http://evil.example) ![x](http://t.example/p.png) <img src=x onerror=1> fixes #12\n\n<!-- hidden -->\n## Device steps\n\nstep one\nstep two\n";
    const n = notes({ commits: [{ sha: B, subject: "`whoami` $(x) @someone" }, { sha: C, subject: "m" }], prs: { [C]: [pr(8, "Title @team <b>bold</b> #3", body)] } });
    expect(n).not.toMatch(/[<>`]/);
    expect(n).not.toMatch(/@(?!\u200b)/);
    expect(n).not.toMatch(/#\d/);
    expect(n).not.toContain("hidden");
    expect(n.match(/https?:\/\/\S*/g)).toEqual(["https://github.com/o/r/pull/8)"]); // the only address is the one the script builds from the repository name
    expect(n).not.toContain("evil.example");
    expect(n).toContain("step one step two");
    for (const l of n.split("\n")) expect(l.length).toBeLessThan(700);
  });

  it("long text is cut, none/blank sections are left out", () => {
    expect(clean("x".repeat(500)).length).toBe(300);
    expect(section("## User-facing note\n\n\n## Device steps\n\nnone: covered by tests", "User-facing note").trim()).toBe("");
    const n = notes({ commits: [{ sha: B, subject: "m" }], prs: { [B]: [pr(2, "t", "## User-facing note\n\nnone\n\n## Device steps\n\nnone: covered by tests")] } });
    expect(n).not.toContain("Note:");
    expect(n).not.toContain("Device:");
    expect(notes({ commits: [{ sha: B, subject: "m" }], prs: { [B]: [pr(2, "t", null)] } })).toContain("[PR 2]");
  });

  it("the command line with no earlier build needs neither git history nor the network", () => {
    const out = execFileSync("node", ["scripts/dev-notes.mjs", "--source", E, "--last", "", "--repo", "o/r"], { encoding: "utf8" });
    expect(out).toBe(notes({ last: "" }));
  });
});

describe("dev-ci-gate: a dev build needs every required CI job green on that commit", () => {
  const ok = REQUIRED_CI_JOBS.map((name) => ({ name, conclusion: "success" }));
  it("the required jobs are the ones of ci.yml's push run (the advisory newest-Obsidian leg is not one)", () => {
    expect(REQUIRED_CI_JOBS).toEqual(["check", "e2e (pinned)", "e2e (newest)", "obsidian-smoke", "obsidian-ui"]);
    expect(requiredJobsGreen(ok).ok).toBe(true);
  });
  it("a red advisory leg does not block; a red, cancelled, skipped, unfinished or missing required job does", () => {
    expect(requiredJobsGreen([...ok, { name: "obsidian-ui-newest", conclusion: "failure" }]).ok).toBe(true);
    for (const c of ["failure", "cancelled", "skipped", null]) {
      const r = requiredJobsGreen(ok.map((j) => (j.name === "obsidian-ui" ? { ...j, conclusion: c as string } : j)));
      expect(r.ok).toBe(false);
      expect(r.problems.join()).toContain("obsidian-ui");
    }
    const r = requiredJobsGreen(ok.filter((j) => j.name !== "check"));
    expect(r.problems).toEqual(["check: did not run"]);
  });
  it("a job that ran twice (a re-run leg) must be green every time it is reported", () => {
    expect(requiredJobsGreen([...ok, { name: "check", conclusion: "failure" }]).ok).toBe(false);
  });
  it("the command line exits 1 with the reason, 0 when green", () => {
    const lines = (j: object[]) => j.map((x) => JSON.stringify(x)).join("\n");
    expect(execFileSync("node", ["scripts/dev-ci-gate.mjs"], { input: lines(ok), encoding: "utf8" })).toContain("green");
    let code = 0, out = "";
    try { execFileSync("node", ["scripts/dev-ci-gate.mjs"], { input: lines(ok.slice(1)), encoding: "utf8" }); } catch (e) { code = (e as { status: number }).status; out = String((e as { stdout: string }).stdout); }
    expect(code).toBe(1);
    expect(out).toContain("check: did not run");
  });
});
