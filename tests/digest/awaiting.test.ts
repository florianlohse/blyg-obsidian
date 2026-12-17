import { describe, expect, it } from "vitest";
import { awaitingState, type AwaitFacts } from "../../src/digest/awaiting";
import { forgetCross, registerOpen, take, tapped } from "../../src/app/crossRefresh";

const base: AwaitFacts = { fetching: false, writing: false, checking: false, failure: null, online: true, autoOn: true };

describe("what the AI digest waits for (never the plain list)", () => {
  it("running work comes first, then sync, then a failure, then offline, then 'not allowed to write by itself'", () => {
    expect(awaitingState({ ...base, fetching: true, writing: true }).title).toBe("Fetching new posts…");
    expect(awaitingState({ ...base, writing: true, failure: "x" }).title).toBe("AI digest loading…");
    expect(awaitingState({ ...base, checking: true, failure: "x" }).title).toBe("Waiting for sync");
    expect(awaitingState({ ...base, failure: "No key.", online: false }).text).toContain("No key.");
    expect(awaitingState({ ...base, online: false }).title).toBe("You are offline");
    expect(awaitingState({ ...base, autoOn: false }).action).toBe("Write the digest");
    expect(awaitingState(base).title).toBe("Waiting for sync");
  });
  it("a failure and the 'not written yet' state offer the write; running work offers none", () => {
    expect(awaitingState({ ...base, failure: "x" }).action).toBe("Try again");
    expect(awaitingState({ ...base, writing: true }).action).toBeNull();
    expect(awaitingState({ ...base, writing: true }).busy).toBe(true);
    expect(awaitingState({ ...base, failure: "x" }).busy).toBe(false);
  });
});

describe("one Refresh tap refreshes both views", () => {
  it("a tap on one side flags the other, once, and only for a while", () => {
    forgetCross();
    tapped("feed", 1000);
    expect(take("feed", 2000)).toBe(false);
    expect(take("digest", 2000)).toBe(true);
    expect(take("digest", 2000)).toBe(false);
    tapped("digest", 1000);
    expect(take("feed", 1000 + 11 * 60_000)).toBe(false); // stale
  });
  it("an open other side is refreshed at once and no flag is left", () => {
    forgetCross();
    let n = 0;
    const off = registerOpen("digest", () => void n++);
    tapped("feed");
    expect(n).toBe(1);
    off();
    expect(take("digest")).toBe(false);
  });
});
