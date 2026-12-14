// #414: "In response to" above a reply's body.
import { describe, expect, it } from "vitest";
import { inResponseText, targetOf } from "../src/ui/readerInResponse";
import type { ReadingPost } from "../src/studio/reading";

const post = (over: Partial<ReadingPost>): ReadingPost => ({ subscriptionId: "s", subscriptionTitle: "Blog B", origin: "https://b.example", remoteId: "1", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });

describe("In response to (#414)", () => {
  it("names the author of the target when the list holds it", () => {
    const target = post({ remoteId: "t1", authorName: "Ana" });
    const reply = post({ remoteId: "r1", isReply: true, stubTarget: { origin: "https://b.example", id: "t1" } });
    expect(targetOf(reply, [target, reply])).toBe(target);
    expect(inResponseText(reply, [target, reply])).toBe("In response to Ana");
  });
  it("names the blyg's host when the target is not held, and says nothing for a post that answers nothing", () => {
    const reply = post({ isReply: true, stubTarget: { origin: "https://c.example", id: "x" } });
    expect(targetOf(reply, [])).toBeNull();
    expect(inResponseText(reply, [])).toBe("In response to c.example");
    expect(inResponseText(post({}), [])).toBeNull();
    expect(inResponseText(post({ isReply: true }), [])).toBeNull();
  });
});
