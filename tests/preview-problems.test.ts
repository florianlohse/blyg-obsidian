import { describe, expect, it } from "vitest";
import { explainPreviewProblem } from "../src/publish/previewProblems";

describe("#214 preview problems for a quote", () => {
  const d = "![[10gt8b0hkqynxfgacs55sk1zt6]]";
  it("explains a passage that is not in the current version", () => {
    const m = explainPreviewProblem(d, "quoted passage not found in the target's version 2");
    expect(m).toContain("not in version 2");
    expect(m).toContain("Insert quote");
  });
  it("explains a withdrawn item", () => expect(explainPreviewProblem(d, "item is withdrawn")).toContain("withdrawn the item"));
  it("explains an unknown item", () => expect(explainPreviewProblem(d, "unknown item")).toContain("does not know that item"));
  it("shows any other reason as the Studio wrote it", () => {
    expect(explainPreviewProblem(d, "something new")).toBe(`${d}: something new`);
    expect(explainPreviewProblem(null, "something new")).toBe("something new");
  });
});
