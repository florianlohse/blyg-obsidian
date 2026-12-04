// "Saving…" in the open post's thumb row is not clipped on a phone (#370): it keeps its own width, the spacers give way first, and below 400 px it is just "Saving…". Measured in a browser
// at 320, 375 and 393 px while making the change; this pins the rules so a later edit does not bring the clipping back.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("styles.css", "utf8");

describe("the thumb row's Saving… line", () => {
  it("takes its own width instead of a share of what is left", () => {
    expect(css).toMatch(/\.blyg-reader-bar-thumb > \.blyg-saving \{ flex: none; \}/);
    expect(css).not.toMatch(/\.blyg-reader-bar-thumb > \.blyg-saving \{ flex: 1 1 0; \}/);
  });
  it("drops the word 'bookmark' in this row up to 400 px, and tightens the gaps while it shows up to 360 px", () => {
    expect(css).toMatch(/@media \(max-width: 400px\) \{ \.blyg-reader-bar-thumb \.blyg-saving-obj \{ display: none; \} \}/);
    expect(css).toMatch(/@media \(max-width: 360px\) \{ \.blyg-reader-header \.blyg-reader-bar-thumb\.is-saving \{ gap: var\(--size-4-1\); \} \}/);
  });
  it("leaves Reply and the steps as they were (never shrunk by this line)", () => {
    expect(css).toMatch(/\.blyg-reader-bar-thumb \.blyg-reader-check, \.blyg-reader-bar-thumb \.blyg-reader-replybtn, \.blyg-reader-bar-thumb \.blyg-reader-steps \{ flex: none; \}/);
  });
});
