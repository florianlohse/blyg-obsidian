// The release notes of a dev build: the exact first line the next gate parses ("Source commit: <40 hex>"), a fixed explanation, and the changes since the previous dev build
// (merged pull requests with their public "User-facing note" and "Device steps", plus any commit that came in without a pull request). Pull request text is DATA from the
// public repository: it is flattened to one line, cut short and stripped of what could link, mention or embed anything before it goes into the notes file. The file is handed
// to `gh release create --notes-file`; nothing here is ever passed through a shell. Never infers a build from a version number: only source commits and ancestry.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const INTRO = "A development build of Blyg for Obsidian, for testers using BRAT. Do not use it in the same vault as the real plugin.";
const MAX = 300;

/** One line, cut short, nothing that links (addresses are replaced), mentions, embeds or autolinks. */
export function clean(text, max = MAX) {
  let t = String(text ?? "").replace(/<!--[\s\S]*?-->/g, " ").replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, "(link)").replace(/\bwww\.\S+/gi, "(link)").replace(/[<>[\]`]/g, "").replace(/@/g, "@\u200b").replace(/#(?=\d)/g, "#\u200b").replace(/\s+/g, " ").trim();
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + "…";
  return t;
}

/** The text under a `## <heading>` of a pull request body, up to the next heading. */
export function section(body, heading) {
  const m = new RegExp(`^##[ \\t]+${heading}[ \\t]*\\r?\\n([\\s\\S]*?)(?=^##[ \\t]|(?![\\s\\S]))`, "im").exec(String(body ?? ""));
  return m ? m[1] : "";
}

const isNone = (t) => t === "" || /^none\b/i.test(t);

/**
 * @param {{sourceSha: string, lastSha: string, repo: string, ancestor: (a: string, b: string) => boolean,
 *   log: (a: string, b: string) => {sha: string, subject: string}[], prsFor: (sha: string) => {number: number, title: string, body: string | null, merged: boolean, base: string}[]}} i
 * @returns {string}
 */
export function renderNotes(i) {
  const head = `Source commit: ${i.sourceSha}\n\n${INTRO}\n\n`;
  if (!/^[0-9a-f]{40}$/.test(i.lastSha)) return head + "Changes: there is no earlier dev build to compare with.\n";
  if (!i.ancestor(i.lastSha, i.sourceSha)) return head + `Changes: the previous build's source (${i.lastSha.slice(0, 7)}) is not an ancestor of this one, so no change list is given.\n`;
  const seen = new Set();
  const lines = [];
  for (const c of i.log(i.lastSha, i.sourceSha)) {
    const prs = i.prsFor(c.sha).filter((p) => p.merged && p.base === "main");
    if (prs.length === 0) { lines.push(`- commit ${c.sha.slice(0, 7)} (no pull request): ${clean(c.subject, 120)}`); continue; }
    for (const p of prs) {
      if (seen.has(p.number)) continue;
      seen.add(p.number);
      const note = clean(section(p.body, "User-facing note")), dev = clean(section(p.body, "Device steps"));
      let l = `- [PR ${p.number}](https://github.com/${i.repo}/pull/${p.number}) ${clean(p.title, 120)}`;
      if (!isNone(note)) l += `\n  - Note: ${note}`;
      if (!isNone(dev)) l += `\n  - Device: ${dev}`;
      lines.push(l);
    }
  }
  const since = `since the previous dev build (source ${i.lastSha.slice(0, 7)})`;
  return head + (lines.length ? `Changes ${since}:\n\n${lines.join("\n")}\n` : `Changes ${since}: none (a manual run, or nothing merged).\n`);
}

function run(cmd, args) { return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }); }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n) => { const k = process.argv.indexOf(`--${n}`); return k > -1 ? (process.argv[k + 1] ?? "") : ""; };
  const repo = arg("repo");
  const out = renderNotes({
    sourceSha: arg("source"), lastSha: arg("last"), repo,
    ancestor: (a, b) => { try { execFileSync("git", ["merge-base", "--is-ancestor", a, b]); return true; } catch { return false; } },
    log: (a, b) => run("git", ["log", "--first-parent", "--reverse", "--format=%H%x09%s", `${a}..${b}`]).split("\n").filter(Boolean).map((l) => { const [sha, ...r] = l.split("\t"); return { sha: sha ?? "", subject: r.join("\t") }; }),
    prsFor: (sha) => JSON.parse(run("gh", ["api", `repos/${repo}/commits/${sha}/pulls`, "--jq", "[.[] | {number, title, body, merged: (.merged_at != null), base: .base.ref}]"]) || "[]"),
  });
  process.stdout.write(out);
}
