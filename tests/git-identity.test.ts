import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Why this exists: GitHub reads `<name>@users.noreply.github.com` as the account `<name>`.
 * A workflow that committed as `release@users.noreply.github.com` credited every release commit to an
 * unrelated stranger account and listed it as a contributor. A bot or script identity must carry the
 * numeric id (`<id>+<login>@users.noreply.github.com`, e.g. the github-actions[bot] one), never a bare name.
 * Assembled from parts so this file does not contain the pattern it forbids.
 */
const NOREPLY = ["users", "noreply", "github", "com"].join(".");
const BARE = new RegExp(`(^|[^\\w+.-])([A-Za-z0-9][A-Za-z0-9-]*)@${NOREPLY.replace(/\./g, "\\.")}`, "g");

/** Every bare-name noreply address in `text` (a numeric `<id>+<login>` prefix is fine). */
export function bareNoreply(text: string): string[] {
  return [...text.matchAll(BARE)].map((m) => `${m[2]}@${NOREPLY}`);
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

describe("git identity: no bare-name noreply address", () => {
  it("the detector flags a bare name and accepts an id-prefixed one", () => {
    expect(bareNoreply(`x <a@${NOREPLY}>`)).toEqual([`a@${NOREPLY}`]);
    expect(bareNoreply(`user.email "release@${NOREPLY}"`)).toEqual([`release@${NOREPLY}`]);
    expect(bareNoreply(`41898282+github-actions[bot]@${NOREPLY}`)).toEqual([]);
    expect(bareNoreply(`111463687+someone@${NOREPLY}`)).toEqual([]);
  });

  it("no tracked file (workflows, scripts, docs) names one", () => {
    const bad: string[] = [];
    for (const f of git("ls-files", "-z").split("\0").filter(Boolean)) {
      if (/\.(png|jpe?g|gif|webp|woff2?|ttf|zip|gz)$/i.test(f)) continue;
      let text: string;
      try { text = readFileSync(f, "utf8"); } catch { continue; }
      for (const hit of bareNoreply(text)) bad.push(`${f}: ${hit}`);
    }
    expect(bad).toEqual([]);
  });

  it("no commit in this checkout's history was authored or committed as one", () => {
    const rows = git("log", "--format=%H%x09%ae%x09%ce").split("\n").filter(Boolean);
    const bad = rows.filter((r) => bareNoreply(r.split("\t").slice(1).join(" ")).length > 0).map((r) => r.slice(0, 7));
    expect(bad).toEqual([]);
  });
});
