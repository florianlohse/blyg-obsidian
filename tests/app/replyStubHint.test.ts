import { describe, expect, it } from "vitest";
import { stubOriginHint } from "../../src/app/replyStubHint";

describe("the origin a reply note names for its target", () => {
  it("is the property's origin when it names the very item asked about", () => {
    expect(stubOriginHint({ id: "abc", origin: "https://your-blyg.example.com/" }, "abc")).toBe("https://your-blyg.example.com/");
  });
  it("is no hint for another item, a missing or non-text origin, or a property that is not an object", () => {
    for (const stub of [{ id: "other", origin: "https://a/" }, { id: "abc" }, { id: "abc", origin: 7 }, "abc", null, undefined, 5]) expect(stubOriginHint(stub, "abc")).toBeNull();
  });
});
