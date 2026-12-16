import { describe, expect, it } from "vitest";
import { changeLine } from "../../src/ui/readerChangeNote";

const row = (version: number, note: string | null, current = false) => ({ version, at: "2026-12-01T10:00:00Z", note, generated: false, current });

describe("changeLine (#271)", () => {
  it("shows the newest note only", () => {
    expect(changeLine([row(3, "Fixed the table", true), row(2, "Added a table"), row(1, null)])).toBe("Changed in version 3: Fixed the table");
  });
  it("says a version was revised when it has no note", () => {
    expect(changeLine([row(2, null, true), row(1, null)])).toBe("Revised in version 2");
    expect(changeLine([row(2, "  ", true), row(1, null)])).toBe("Revised in version 2");
  });
  it("shortens a long note and joins its lines", () => {
    const text = changeLine([row(2, `Line one\n\nline two ${"x".repeat(400)}`, true)]);
    expect(text?.startsWith("Changed in version 2: Line one line two")).toBe(true);
    expect((text ?? "").length).toBeLessThan(290);
    expect(text?.endsWith("…")).toBe(true);
  });
  it("gives no line for a first version or no rows", () => {
    expect(changeLine([row(1, "First", true)])).toBeNull();
    expect(changeLine([])).toBeNull();
  });
});
