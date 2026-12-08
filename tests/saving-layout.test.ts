// "Saving…" is one short word and the dots, shown in the status line, which an open post keeps a line for: it is never clipped, the post's buttons are not touched and nothing moves when it shows or goes.
// Pins the rules so a later edit does not bring the crowded "Savingbookmark…" or a shifting thumb row back.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("styles.css", "utf8");

describe("the Saving… line", () => {
  it("has no second word to hide or crowd, and nothing of it is left in the thumb row", () => {
    expect(css).not.toMatch(/blyg-saving-obj/);
    expect(css).not.toMatch(/\.blyg-reader-bar-thumb[^{]*\.blyg-saving/);
    expect(css).not.toMatch(/is-saving/);
  });
  it("is not cut off in the status line", () => {
    expect(css).toMatch(/\.blyg-reader-status > \.blyg-saving \{ flex: none; overflow: visible; \}/);
  });
  it("leaves Reply and the steps as they were (never shrunk by this line)", () => {
    expect(css).toMatch(/\.blyg-reader-bar-thumb \.blyg-reader-check, \.blyg-reader-bar-thumb \.blyg-reader-replybtn, \.blyg-reader-bar-thumb \.blyg-reader-steps \{ flex: none; \}/);
  });
});
