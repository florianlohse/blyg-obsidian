// The one retry of a digest request that got no answer: when it happens, when it does not, what the log may say. Fake transport, no real wait.
import { describe, expect, it } from "vitest";
import { RETRY_DELAY_MS, sendWithOneRetry, whyNoAnswer } from "../../src/digest/transportRetry";
import type { RawRequest, RawResponse } from "../../src/platform/http";

const REQ: RawRequest = { url: "https://api.example.com/v1/messages", method: "POST", headers: { "x-api-key": "sk-secret-0123456789" }, body: "{}" };
const OK: RawResponse = { status: 200, headers: {}, text: "{}" };
const KEY = "sk-secret-0123456789";

function rig(script: Array<RawResponse | Error>) {
  const calls: RawRequest[] = [];
  const waits: number[] = [];
  const notes: string[] = [];
  const transport = async (r: RawRequest): Promise<RawResponse> => {
    calls.push(r);
    const next = script.shift();
    if (next === undefined) throw new Error("script ran out");
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, waits, notes, run: () => sendWithOneRetry(transport, REQ, { key: KEY, note: (t) => notes.push(t), sleep: async (ms) => { waits.push(ms); } }) };
}

describe("sendWithOneRetry", () => {
  it("an answer on the first try is returned and nothing waits", async () => {
    const r = rig([OK]);
    expect(await r.run()).toBe(OK);
    expect(r.calls).toHaveLength(1);
    expect(r.waits).toEqual([]);
    expect(r.notes).toEqual([]);
  });

  it("a rejected first try waits RETRY_DELAY_MS, sends the SAME request again and returns that answer", async () => {
    const r = rig([new Error("connection lost"), OK]);
    expect(await r.run()).toBe(OK);
    expect(r.calls).toEqual([REQ, REQ]);
    expect(r.waits).toEqual([RETRY_DELAY_MS]);
    expect(r.notes).toEqual(["no answer (connection lost); trying once more in 4 s"]);
  });

  it("two rejections end in the second error, after exactly two tries", async () => {
    const r = rig([new Error("first"), new Error("second")]);
    await expect(r.run()).rejects.toThrow("second");
    expect(r.calls).toHaveLength(2);
    expect(r.notes).toEqual(["no answer (first); trying once more in 4 s", "no answer the second time either (second)"]);
  });

  it("a non-2xx answer is an answer: returned as it is, never retried", async () => {
    for (const status of [400, 401, 429, 500, 529]) {
      const bad: RawResponse = { status, headers: {}, text: "x" };
      const r = rig([bad, OK]);
      expect(await r.run()).toBe(bad);
      expect(r.calls).toHaveLength(1);
    }
  });

  it("never more than one retry, however the script goes", async () => {
    const r = rig([new Error("a"), new Error("b"), OK]);
    await expect(r.run()).rejects.toThrow("b");
    expect(r.calls).toHaveLength(2);
  });
});

describe("whyNoAnswer", () => {
  it("is one short line without the key, whatever was thrown", () => {
    expect(whyNoAnswer(new Error(`bad ${KEY}\nnext line`), KEY)).not.toContain(KEY);
    expect(whyNoAnswer(new Error("a\n  b\tc"), KEY)).toBe("a b c");
    expect(whyNoAnswer("plain string", KEY)).toBe("plain string");
    expect(whyNoAnswer(undefined, KEY)).toBe("undefined");
    expect(whyNoAnswer(new Error(""), KEY)).toBe("no message");
    expect(whyNoAnswer(new Error("x".repeat(500)), KEY).length).toBe(120);
  });
});
