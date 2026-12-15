import { describe, expect, it } from "vitest";
import { replyPassage } from "../src/ui/selectionMemory";

describe("the passage Reply quotes", () => {
  it("is the live selection when there is one", () => {
    expect(replyPassage("live words", "older")).toBe("live words");
  });
  it("is the remembered passage when the tap on Reply cleared the selection, however long ago it was selected", () => {
    // Regression (2026-12-15): the memory used to expire 1.5 s after the last selection change, so a passage read for a few seconds was dropped and Reply sent the whole post.
    expect(replyPassage("", "the selected passage")).toBe("the selected passage");
    expect(replyPassage("  ", "the selected passage")).toBe("the selected passage");
  });
  it("is empty when nothing was ever selected", () => {
    expect(replyPassage("", "")).toBe("");
  });
});
