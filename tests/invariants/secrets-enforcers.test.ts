// Enforcers for two claims of AGENTS.md that were "prose only": "Settings store the entry's name, never its value" and "never put a token in a URL or a log line".
// Tripwires, not proofs: they fail when a NEW place appears, so adding one is a deliberate edit with a reason.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../src/settings/schema";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith(".ts") ? [join(dir, n)] : []));
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const files = walk("src").map((f) => ({ file: f.replace(/\\/g, "/"), text: strip(readFileSync(f, "utf8")) }));

/** Every key path of a settings object whose value is a string, with the value. */
function stringLeaves(value: unknown, path: string[] = []): Array<{ path: string; value: string }> {
  if (typeof value === "string") return [{ path: path.join("."), value }];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => stringLeaves(v, [...path, k]));
}

describe("settings hold the name of a keychain entry, never a secret", () => {
  const leaves = [...stringLeaves(defaultSettings("release")), ...stringLeaves(defaultSettings("dev"))];
  const SECRETISH = /(token|secret|password|passwd|apikey|api_key|bearer|credential)/i;
  // A setting that is about a secret is only allowed as the NAME of a keychain entry (`…SecretName`). `dailyTokenCeiling` is a spending limit in model tokens, not a credential.
  const ALLOWED = (key: string): boolean => /SecretName$/.test(key) || key === "digest.dailyTokenCeiling";
  it("every string setting that sounds like a secret is a keychain entry's name", () => {
    const offenders = leaves.map((l) => l.path).filter((p) => SECRETISH.test(p) && !ALLOWED(p.split(".").slice(-2).join(".")) && !ALLOWED(p.split(".").pop() ?? ""));
    expect([...new Set(offenders)]).toEqual([]);
  });
  it("the settings do have the keychain-name fields this test is about (so it cannot pass by finding nothing)", () => {
    const names = new Set(leaves.map((l) => l.path.split(".").pop()));
    expect(names.has("tokenSecretName")).toBe(true);
    expect(names.has("keySecretName")).toBe(true);
  });
  it("no default value looks like a credential", () => {
    const CREDENTIAL = /(ghp_|gho_|github_pat_|sk-ant-|sk-[A-Za-z0-9]{20,}|xox[bap]-|Bearer\s+\S{8,})/;
    expect(leaves.filter((l) => CREDENTIAL.test(l.value))).toEqual([]);
  });
});

describe("a token or key is never put into a URL, and reaches text only as a Bearer header or through redact()", () => {
  it("no query parameter in src carries a token or key", () => {
    const offenders = files.filter((f) => /[?&](access_token|token|apikey|api_key|key|secret)=/i.test(f.text)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });
  // Limit: a variable that is just called `key` or `value` is not matched; the digest's sends pass the key through redact() and tests/redact.test.ts covers that.
  it("a template literal interpolates a secret-named variable only after `Bearer ` or inside redact(…)", () => {
    const NAMED = /\b(token|cleanToken|apiKey|secret|bearer|authToken)\b/; // the AI key is often just `key` in the digest code: too common a word to match, see the limit below
    const offenders: string[] = [];
    for (const f of files) {
      for (const m of f.text.matchAll(/(.{0,10})\$\{([^}]*)\}/g)) {
        const [, before, expr] = m;
        if (!expr || !NAMED.test(expr.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""'))) continue; // words inside string literals are not variables
        if (/Bearer $/.test(before ?? "")) continue;
        if (/^\s*(redact|whyNoAnswer)\(/.test(expr)) continue; // whyNoAnswer redacts its argument (digest/transportRetry.ts)
        offenders.push(`${f.file}: \${${expr.trim()}}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
