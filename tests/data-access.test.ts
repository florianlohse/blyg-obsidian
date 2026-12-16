import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// docs/DATA-ACCESS.md answers the community review's "vault enumeration" and "clipboard access" recommendations. These keep it true: a new call site must be listed there.
const root = fileURLToPath(new URL("../", import.meta.url));
const doc = readFileSync(join(root, "docs/DATA-ACCESS.md"), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : [];
  });
}
const files = sources(join(root, "src")).map((p) => ({ path: relative(root, p).replaceAll("\\", "/"), text: readFileSync(p, "utf8") }));
/** How often `re` matches in each source file (files without a match are left out). */
const tally = (re: RegExp): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const f of files) {
    const n = (f.text.match(re) ?? []).length;
    if (n > 0) out[f.path] = n;
  }
  return out;
};

describe("data access: every vault listing and clipboard call is documented", () => {
  it("vault listings (getMarkdownFiles, getFiles) appear only in the files the page lists, as often as it lists them", () => {
    const found = tally(/\.get(MarkdownFiles|Files)\(\)/g);
    expect(found).toEqual({ "src/main.ts": 5, "src/app/shareEntry.ts": 1, "src/platform/obsidianVault.ts": 1, "src/app/passageEntry.ts": 1, "src/platform/obsidianNotes.ts": 1 });
    for (const path of Object.keys(found)) expect(doc, path).toContain(`\`${path}\``);
  });
  it("clipboard use is exactly the four user-triggered places the page lists", () => {
    const found = tally(/navigator\.clipboard\.(readText|writeText)/g);
    expect(found).toEqual({ "src/ui/TextModal.ts": 1, "src/ui/WebQuoteModal.ts": 1, "src/app/shareEntry.ts": 1, "src/app/tkEntry.ts": 1 });
    for (const path of Object.keys(found)) expect(doc, path).toContain(`\`${path}\``);
  });
  it("no clipboard read in the background: reads sit inside a button handler or a command", () => {
    const quote = files.find((f) => f.path === "src/ui/WebQuoteModal.ts")!.text;
    expect(quote).toMatch(/setButtonText\("Paste"\)\.onClick\(\(\) => void this\.pasteLink\(\)\)/);
    const share = files.find((f) => f.path === "src/app/shareEntry.ts")!.text;
    expect(share).toContain('id: "open-address-from-clipboard"');
    const tk = files.find((f) => f.path === "src/app/tkEntry.ts")!.text;
    expect(tk).toContain('id: "tk-paste-marked"');
    const text = files.find((f) => f.path === "src/ui/TextModal.ts")!.text;
    expect(text).toMatch(/setButtonText\("Copy"\)[\s\S]*?\.onClick/);
  });
  it("nothing in src reads the clipboard through another door (execCommand, ClipboardEvent handlers)", () => {
    for (const f of files) {
      expect(f.text, f.path).not.toMatch(/execCommand\(\s*["'](copy|paste|cut)/);
      expect(f.text, f.path).not.toMatch(/clipboardData/);
    }
  });
});
