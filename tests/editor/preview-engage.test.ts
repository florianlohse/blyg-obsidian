import { describe, expect, it } from "vitest";
import { engagedAfter, PERSON_EVENTS } from "../../src/editor/previewEngage";

describe("when a quote directive shows as written (#418)", () => {
  it("a cursor merely placed on the line (opening a note) does not engage it: the preview stays", () => {
    expect(engagedAfter(false, { touching: true, byPerson: false })).toBe(false);
  });
  it("a move of the person into the line engages it", () => {
    expect(engagedAfter(false, { touching: true, byPerson: true })).toBe(true);
  });
  it("a move of the person out of the line ends it", () => {
    expect(engagedAfter(true, { touching: false, byPerson: true })).toBe(false);
  });
  it("code moving the selection neither engages nor ends it (the phone's own selection sync after a focus)", () => {
    expect(engagedAfter(true, { touching: false, byPerson: false })).toBe(true);
    expect(engagedAfter(true, { touching: true, byPerson: false })).toBe(true);
    expect(engagedAfter(false, { touching: false, byPerson: false })).toBe(false);
  });
  it("names the CodeMirror user events that count as the person's", () => {
    expect([...PERSON_EVENTS].sort()).toEqual(["delete", "input", "move", "select"]);
  });
});
