import { describe, expect, it } from "vitest";
import { newEditionReadDue, type NewEditionFacts } from "../../src/digest/inputRead";

const CUT = Date.parse("2030-03-10T07:00:00Z");
const facts = (over: Partial<NewEditionFacts> = {}): NewEditionFacts => ({ autoOn: true, current: true, edition: CUT, savedAt: CUT - 3 * 3600_000, online: true, settled: false, doneFor: null, ...over });

describe("the first open of a new edition updates itself when the automatic write is on (#426)", () => {
  it("is due when the saved list is older than the edition's cutoff", () => {
    expect(newEditionReadDue(facts())).toBe(true);
  });
  it("is not due with the automatic write off: an update stays a tap", () => {
    expect(newEditionReadDue(facts({ autoOn: false }))).toBe(false);
  });
  it("is not due when the list was saved after the cutoff (it already holds the edition's posts)", () => {
    expect(newEditionReadDue(facts({ savedAt: CUT + 60_000 }))).toBe(false);
    expect(newEditionReadDue(facts({ savedAt: CUT }))).toBe(false);
  });
  it("is made once per edition and session, then again for the next edition", () => {
    expect(newEditionReadDue(facts({ doneFor: CUT }))).toBe(false);
    expect(newEditionReadDue(facts({ doneFor: CUT - 86_400_000 }))).toBe(true);
  });
  it("waits while a Refresh or a write runs, offline, for an earlier edition, and without an edition or a list time", () => {
    expect(newEditionReadDue(facts({ settled: true }))).toBe(false);
    expect(newEditionReadDue(facts({ online: false }))).toBe(false);
    expect(newEditionReadDue(facts({ current: false }))).toBe(false);
    expect(newEditionReadDue(facts({ edition: null }))).toBe(false);
    expect(newEditionReadDue(facts({ savedAt: null }))).toBe(false);
  });
});
