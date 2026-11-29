import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { READER_FONTS } from "../src/ui/readerFonts";

// The community scanner checks styles.css against browser-support data (it names extended system fonts, partly supported text-decoration, the `all` property and `:has`).
// These keep the stylesheet clear of what it flagged in 1.1.0, without changing how anything looks (see docs/TESTING.md).
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lines = css.split("\n");
const at = (re: RegExp) => lines.flatMap((l, i) => (re.test(l) ? [`${i + 1}: ${l.trim().slice(0, 90)}`] : []));

describe("styles.css and the scanner's browser-support findings", () => {
  it("no extended system font family (ui-serif, ui-sans-serif, ui-monospace, ui-rounded): the stacks name system fonts, so they work offline everywhere", () => {
    expect(at(/\bui-(serif|sans-serif|monospace|rounded)\b/)).toEqual([]);
    for (const stack of Object.values(READER_FONTS)) expect(stack).not.toMatch(/\bui-/);
  });
  it("every font stack keeps a generic family at the end and an Apple, a Windows and an Android choice", () => {
    expect(READER_FONTS.serif).toMatch(/"New York".*"Iowan Old Style".*Georgia.*serif$/);
    expect(READER_FONTS.sans).toMatch(/-apple-system.*"Segoe UI".*Roboto.*sans-serif$/);
    expect(READER_FONTS.mono).toMatch(/Menlo.*Consolas.*monospace$/);
  });
  it("no `all` shorthand and no :has() selector", () => {
    expect(at(/(^|[;{\s])all\s*:/)).toEqual([]);
    expect(at(/:has\(/)).toEqual([]);
  });
  it("no styled text-decoration (colour, style, thickness, or the shorthand with more than a line): plain underline and none are used", () => {
    expect(at(/text-decoration-(color|style|thickness|skip-ink)\s*:/)).toEqual([]);
    expect(at(/text-decoration\s*:[^;}]*\b(dotted|dashed|wavy|double|solid)\b/)).toEqual([]);
  });
  it("the Reception mark is still a dotted accent line, and the date button still has its focus ring", () => {
    expect(css).toMatch(/\.blyg-marginalia-mark\s*\{[^}]*border-bottom:\s*1px dotted var\(--text-accent\)/);
    expect(css).toMatch(/button\.blyg-daily-datebtn:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(css).toMatch(/button\.blyg-daily-datebtn\s*\{[^}]*cursor:\s*pointer/);
  });
});
