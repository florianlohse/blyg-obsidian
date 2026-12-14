import { describe, expect, it } from "vitest";
import { LONG_CHOICE, longChoices } from "../src/ui/chosenNames";

describe("#212 full names of long filter choices", () => {
  it("lists only choices that are set and longer than a closed dropdown shows", () => {
    const long = "A very long blyg name (12)";
    const out = longChoices([
      { label: "Order", text: "Newest first", isSet: false },
      { label: "Blyg", text: long, isSet: true },
      { label: "Length", text: "x".repeat(LONG_CHOICE + 1), isSet: false },
      { label: "Other", text: "Short", isSet: true },
    ]);
    expect(out.map((c) => c.label)).toEqual(["Blyg"]);
  });
});
