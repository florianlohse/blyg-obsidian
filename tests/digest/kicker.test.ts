import { describe, expect, it } from "vitest";
import { kickerOf } from "../../src/digest/kicker";

describe("the Daily's masthead kicker (#327)", () => {
  it("an edition with no AI-written story says it is not edited by AI", () => expect(kickerOf(false, false)).toBe("Your digest · not edited by AI"));
  it("the AI-edited edition keeps its kicker unchanged", () => expect(kickerOf(false, true)).toBe("Your digest"));
  it("an earlier edition keeps its own kicker", () => {
    expect(kickerOf(true, false)).toBe("Earlier edition");
    expect(kickerOf(true, true)).toBe("Earlier edition");
  });
});
