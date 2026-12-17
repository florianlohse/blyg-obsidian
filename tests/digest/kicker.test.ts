import { describe, expect, it } from "vitest";
import { kickerOf } from "../../src/digest/kicker";

describe("the Daily's masthead kicker", () => {
  it("today's edition is \"Your digest\" whether or not the AI wrote it (the AI-off digest has its own chip)", () => expect(kickerOf(false)).toBe("Your digest"));
  it("an earlier edition keeps its own kicker", () => expect(kickerOf(true)).toBe("Earlier edition"));
});
