import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("styles.css", "utf8");

describe("settings stay usable at narrow widths (#191)", () => {
  it("stacks the control under the description when the pane is narrow", () => {
    expect(css).toMatch(/container-type:\s*inline-size/);
    expect(css).toMatch(/@container[^{]*max-width:[^{]*\{[^}]*\.blyg-settings \.setting-item\s*\{[^}]*flex-direction:\s*column/);
  });
  it("gives dropdowns, fields and text areas the full row", () => {
    expect(css).toMatch(/\.blyg-settings \.setting-item-control select[^{]*\{[^}]*width:\s*100%/);
    expect(css).toMatch(/\.blyg-settings \.setting-item-control textarea[^{]*\{[^}]*min-height/);
  });
});
