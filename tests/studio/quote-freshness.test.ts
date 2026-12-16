// #265: the panel's one sentence about quotes whose source has a newer version. Read only: no refresh is offered.
import { describe, expect, it } from "vitest";
import { quoteFreshnessLine, readQuoteFreshness } from "../../src/studio/quoteFreshness";

const row = (status: string) => ({ id: "q", status });

describe("quote freshness", () => {
  it("is not a report when the shape is wrong", () => {
    expect(readQuoteFreshness(null)).toBeNull();
    expect(readQuoteFreshness({ quotes: [] })).toBeNull();
    expect(readQuoteFreshness({ stale: 1 })).toBeNull();
  });

  it("says nothing when every quote is current, retained or unresolvable, or when nothing could be read", () => {
    expect(quoteFreshnessLine(null)).toBe("");
    expect(quoteFreshnessLine(readQuoteFreshness({ stale: 0, quotes: [row("current"), row("retained"), row("unresolvable")] }))).toBe("");
  });

  it("counts refreshable, behind and passage-missing quotes, and trusts the Studio's count when it is larger", () => {
    expect(quoteFreshnessLine(readQuoteFreshness({ stale: 0, quotes: [row("refreshable")] }))).toBe("1 quote has a newer version at its source");
    expect(quoteFreshnessLine(readQuoteFreshness({ stale: 0, quotes: [row("behind"), row("passage-missing"), row("current")] }))).toBe("2 quotes have a newer version at their source");
    expect(quoteFreshnessLine(readQuoteFreshness({ stale: 3, quotes: [row("behind")] }))).toBe("3 quotes have a newer version at their source");
  });
});
