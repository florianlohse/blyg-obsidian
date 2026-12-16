// Enforcers for invariants that had no automated check (AGENTS.md, "Rule to enforcer"). Each one scans the code in src/ (comments removed) and fails when a NEW place appears,
// so adding one is a deliberate edit of the list below, with a reason. These are tripwires, not proofs: they pin where the dangerous calls live, not what every call does.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith(".ts") ? [join(dir, n)] : []));
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const files = walk("src").map((f) => ({ file: f.replace(/\\/g, "/"), text: strip(readFileSync(f, "utf8")) }));
const filesMatching = (re: RegExp): string[] => files.filter((f) => re.test(f.text)).map((f) => f.file).sort();

describe("network: Obsidian's requestUrl is used in one place", () => {
  it("only the transport mentions requestUrl in code", () => {
    expect(filesMatching(/\brequestUrl\b/)).toEqual(["src/platform/obsidianTransport.ts"]);
  });
});

describe("secrets: the keychain is reached in one place", () => {
  it("only the Obsidian ports touch secretStorage or getSecret", () => {
    expect(filesMatching(/\b(secretStorage|getSecret|setSecret)\b/)).toEqual(["src/platform/obsidianPorts.ts"]);
  });
  it("a token is never put into the data file by the settings code: no field named token is saved", () => {
    // The settings migration and tests/settings.test.ts pin the value side; this pins that no module outside the settings writes `token:` into a saved object.
    const offenders = files.filter((f) => !f.file.startsWith("src/settings/") && /\bsaveData\([^)]*\btoken\b/.test(f.text)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });
});

describe("the vault: files are written from a known list of places", () => {
  // Adapter writes go to the plugin's own folder (caches, registers, drafts' origin lists); vault.create and vault.process make or change the user's notes, after the remote write succeeded.
  // Strangers' text reaches the vault only through these: the reader cache and the digest's retained posts are in the plugin's own folder (adapter.write), never in a note.
  const WRITES_TO_PLUGIN_FOLDER = ["src/app/followHost.ts", "src/app/passageDraftEntry.ts", "src/app/passageEntry.ts", "src/digest/register.ts", "src/main.ts"];
  const MAKES_OR_CHANGES_NOTES = ["src/app/editionLinksEntry.ts", "src/app/newItemFile.ts", "src/app/passageDraftEntry.ts", "src/app/passageEntry.ts", "src/main.ts", "src/platform/obsidianVault.ts"];
  it("adapter writes happen only in the listed files", () => {
    const found = filesMatching(/adapter\.(write|append|writeBinary)\s*\(/);
    expect(found.filter((f) => !WRITES_TO_PLUGIN_FOLDER.includes(f))).toEqual([]);
  });
  it("notes are created or rewritten only in the listed files", () => {
    const found = filesMatching(/\bvault\.(create|process|modify|append)\s*\(|processFrontMatter\s*\(/);
    expect(found.filter((f) => !MAKES_OR_CHANGES_NOTES.includes(f))).toEqual([]);
  });
  it("nothing in src/reader-side modules creates a note: the digest and the reader never call vault.create", () => {
    const readers = files.filter((f) => /^src\/(digest|studio|ui)\//.test(f.file) && /\bvault\.(create|modify|process|append)\s*\(/.test(f.text)).map((f) => f.file);
    expect(readers).toEqual([]);
  });
});
