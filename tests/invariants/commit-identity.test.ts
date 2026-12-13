// A commit identity of the form `<name>@users.noreply.github.com` (no numeric id in front) is read by GitHub as the ACCOUNT called <name>. A workflow once committed as `release@…`,
// and an unrelated stranger's account became the repository's contributor. This pins that it cannot happen again: no file here names such an identity, and (where the history is
// available) every commit's author and committer is on the short list of known identities.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Known identities: GitHub's web committer, the Actions bot (with its numeric id), the Claude co-author address, and a person's own noreply address WITH its numeric id. */
const KNOWN = [/^noreply@github\.com$/, /^41898282\+github-actions\[bot\]@users\.noreply\.github\.com$/, /^noreply@anthropic\.com$/, /^\d+\+[A-Za-z0-9-]+@users\.noreply\.github\.com$/];
const known = (email: string): boolean => KNOWN.some((r) => r.test(email));

describe("commit identities", () => {
  it("no workflow or script sets a bare `<name>@users.noreply.github.com` identity", () => {
    const files: string[] = [];
    for (const dir of [".github/workflows", "scripts"]) if (existsSync(dir)) for (const f of readdirSync(dir)) files.push(join(dir, f));
    const bad: string[] = [];
    for (const f of files) {
      if (!/\.(ya?ml|mjs|sh)$/.test(f)) continue;
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/[A-Za-z0-9._[\]+-]*@users\.noreply\.github\.com/g)) {
        if (!known(m[0])) bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("every commit in the available history has a known author and committer", () => {
    let out = "";
    try {
      if (execFileSync("git", ["rev-parse", "--is-shallow-repository"], { encoding: "utf8" }).trim() === "true") return; // a shallow clone shows only part of the history
      out = execFileSync("git", ["log", "--all", "--format=%ae%n%ce"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    } catch {
      return; // no git here (an exported tree): nothing to check
    }
    const unknown = [...new Set(out.split("\n").filter((e) => e !== "" && !known(e)))];
    expect(unknown).toEqual([]);
  });
});
