// #245: a reply in the edition whose parent is from before it shows that parent as earlier context.
import { describe, expect, it } from "vitest";
import { earlierParent } from "../../src/digest/earlierContext";
import type { ReadingPost } from "../../src/studio/reading";

const day = 86_400_000;
const since = Date.parse("2026-12-16T00:00:00Z");
const p = (over: Partial<ReadingPost>): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "S", origin: "https://a.example/", remoteId: "x", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: new Date(since + day / 2).toISOString(), created: null, isReply: false, contentHtml: "", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over });
const reply = p({ remoteId: "r", isReply: true, stubTarget: { origin: "https://a.example/", id: "parent" } });
const old = (over: Partial<ReadingPost> = {}): ReadingPost => p({ remoteId: "parent", observedAt: new Date(since - 3 * day).toISOString(), ...over });

describe("earlierParent", () => {
  it("finds a held parent from before the edition, by origin and id", () => {
    expect(earlierParent(reply, [reply, old()], since, false)?.remoteId).toBe("parent");
  });
  it("is null for a parent inside the edition, an evicted one and a post without a target", () => {
    expect(earlierParent(reply, [reply, old({ observedAt: new Date(since + 1000).toISOString() })], since, false)).toBeNull();
    expect(earlierParent(reply, [reply], since, false)).toBeNull();
    expect(earlierParent(p({}), [old()], since, false)).toBeNull();
  });
  it("is not fooled by the same id in another blyg (a decoy) or by a withdrawn parent", () => {
    expect(earlierParent(reply, [reply, old({ origin: "https://evil.example/" })], since, false)).toBeNull();
    expect(earlierParent(reply, [reply, old({ withdrawn: true })], since, false)).toBeNull();
  });
  it("follows the edition's window rule: by creation date when the edition does", () => {
    const made = old({ observedAt: new Date(since + day / 4).toISOString(), created: new Date(since - 5 * day).toISOString() });
    expect(earlierParent(reply, [reply, made], since, false)).toBeNull();
    expect(earlierParent(reply, [reply, made], since, true)?.remoteId).toBe("parent");
  });
});
