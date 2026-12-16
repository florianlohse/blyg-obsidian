// S15 chunk 2b: mentions shown like posts.
import { describe, expect, it } from "vitest";
import type { InboundMention, ReadingPost } from "../src/studio/reading";
import { hostOf, limiter, mentionBadge, mentionLead, postFromPeek, postOfMention, sameOrigin, visibleMentions, mentionsLabel, newMentionCount, markMentionsSeen, mentionsSeenAt } from "../src/ui/readerMentions";

const m = (over: Partial<InboundMention> = {}): InboundMention => ({ id: "m1", targetItemId: "t1", relation: "stub", status: "verified", hidden: false, sourceOrigin: "https://B.example/", sourceId: "x1", sourcePage: "https://b.example/x1/", sourceAuthorName: "Bea", firstSeen: "2026-11-10T10:00:00Z", ...over });
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "B", origin: "https://b.example", remoteId: "x1", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: "<p>hi</p>", contentMd: "hi", authorName: null, authorUrl: null, sourceUrl: null, ...over });

describe("mentions as posts", () => {
  it("the same blyg is found whatever the case of the host or a closing slash", () => {
    expect(sameOrigin("https://B.example/", "https://b.example")).toBe(true);
    expect(sameOrigin("https://b.example", "https://c.example")).toBe(false);
    expect(sameOrigin(null, "https://b.example")).toBe(false);
  });
  it("a mention's post comes from the list when the Studio reads that blyg", () => {
    expect(postOfMention([post({ remoteId: "other" }), post()], m())?.remoteId).toBe("x1");
    expect(postOfMention([post({ origin: "https://c.example" })], m())).toBeNull();
    expect(postOfMention([post()], m({ sourceId: null }))).toBeNull();
  });
  it("a peek becomes a post; with no subscription it has no read mark's home, and a withdrawn one has no text", () => {
    const got = postFromPeek(m(), { origin: "https://b.example", id: "x1", kind: "thread", version: 2, contentHtml: "<p>t</p>", url: "https://b.example/x1/", subscriptionId: null });
    expect(got).toMatchObject({ subscriptionId: "", kind: "thread", version: 2, isReply: true, authorName: "Bea", sourceUrl: "https://b.example/x1/", withdrawn: false });
    const gone = postFromPeek(m(), { origin: "https://b.example", id: "x1", kind: "withdrawn", version: 3, contentHtml: "<p>secret</p>", url: "", subscriptionId: "s9" });
    expect(gone).toMatchObject({ withdrawn: true, contentHtml: "", subscriptionId: "s9", sourceUrl: "https://b.example/x1/" });
  });
  it("says in plain words who did what", () => {
    expect(mentionLead(m())).toBe("Bea replied to your item");
    expect(mentionLead(m({ relation: "transclusion", sourceAuthorName: null }))).toBe("b.example quoted your item");
    expect(mentionLead(m({ relation: null, sourceAuthorName: null, sourceOrigin: null }))).toBe("Someone linked to your item");
  });
  it("shows verified and pending mentions the owner has not hidden, newest first", () => {
    const list = [m({ id: "a", firstSeen: "2026-11-01T00:00:00Z" }), m({ id: "b", hidden: true }), m({ id: "c", status: "failed" }), m({ id: "d", status: "gone" }), m({ id: "e", status: "pending", firstSeen: "2026-11-12T00:00:00Z" })];
    expect(visibleMentions(list).map((x) => x.id)).toEqual(["e", "a"]);
  });
  it("the limiter runs at most the given number of jobs at once and finishes them all", async () => {
    const run = limiter(2);
    let now = 0;
    let peak = 0;
    const job = async (): Promise<number> => {
      now++;
      peak = Math.max(peak, now);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      now--;
      return 1;
    };
    const done = await Promise.all(Array.from({ length: 7 }, () => run(job)));
    expect(done).toHaveLength(7);
    expect(peak).toBe(2);
  });
});

describe("the badge of a mention card", () => {
  it("says what the post did to your item, in a few words", () => {
    expect(mentionBadge("stub")).toBe("replied to you");
    expect(mentionBadge("transclusion")).toBe("quoted you");
    expect(mentionBadge("fork")).toBe("forked yours");
    expect(mentionBadge("source")).toBe("cited you");
    expect(mentionBadge("other" as InboundMention["relation"])).toBe("linked to you");
  });
  it("hostOf gives the host of an address, and null for none or a broken one", () => {
    expect(hostOf("https://b.example/x")).toBe("b.example");
    expect(hostOf(null)).toBeNull();
    expect(hostOf("not an address")).toBeNull();
  });
});

describe("the Mentions tab's count of new mentions (#315)", () => {
  const at = (iso: string, over: Partial<InboundMention> = {}): InboundMention => m({ firstSeen: iso, ...over });
  const seen = Date.parse("2026-12-05T12:00:00Z");
  it("counts the visible mentions first seen after the last look", () => {
    const all = [at("2026-12-05T13:00:00Z", { id: "a" }), at("2026-12-06T09:00:00Z", { id: "b" }), at("2026-12-04T09:00:00Z", { id: "c" })];
    expect(newMentionCount(all, seen)).toBe(2);
  });
  it("does not count hidden or failed mentions", () => {
    const all = [at("2026-12-06T09:00:00Z", { id: "a", hidden: true }), at("2026-12-06T09:00:00Z", { id: "b", status: "failed" })];
    expect(newMentionCount(all, seen)).toBe(0);
  });
  it("counts nothing before a first look has set the mark", () => expect(newMentionCount([at("2026-12-06T09:00:00Z")], null)).toBe(0));
  it("says how many are new, else the total as before", () => {
    expect(mentionsLabel(7, 3)).toBe("Mentions · 3 new");
    expect(mentionsLabel(7, 0)).toBe("Mentions (7)");
    expect(mentionsLabel(0, 0)).toBe("Mentions (0)");
  });
});

describe("where the last-looked time is kept (#315)", () => {
  const app = {} as never; // never touched when the host has its own store (the settings, which sync)
  const store = (start: number | null) => {
    const s = { v: start, marks: 0, at: () => s.v, mark: () => { s.marks++; s.v = 1234; } };
    return s;
  };
  it("reads the host's store, not this device's", () => {
    const s = store(500);
    expect(mentionsSeenAt(app, { mentionsSeen: s })).toBe(500);
    expect(s.marks).toBe(0);
  });
  it("the first look sets the mark and counts nothing as news", () => {
    const s = store(null);
    expect(mentionsSeenAt(app, { mentionsSeen: s })).toBeNull();
    expect(s.marks).toBe(1);
    expect(mentionsSeenAt(app, { mentionsSeen: s })).toBe(1234);
  });
  it("opening the tab marks through the host's store", () => {
    const s = store(500);
    markMentionsSeen(app, { mentionsSeen: s });
    expect(s.marks).toBe(1);
  });
});

describe("#263: an ordinary link is told apart from a reply, a quote, a fork and a citation", () => {
  const relations: Array<InboundMention["relation"]> = ["stub", "transclusion", "fork", "source", null];
  it("gives every relation its own badge and its own lead, in a mixed list", () => {
    const badges = relations.map((r) => mentionBadge(r));
    expect(badges).toEqual(["replied to you", "quoted you", "forked yours", "cited you", "linked to you"]);
    expect(new Set(badges).size).toBe(relations.length);
    const leads = relations.map((r) => mentionLead(m({ relation: r, sourceAuthorName: "Ann" })));
    expect(leads).toEqual(["Ann replied to your item", "Ann quoted your item", "Ann forked your item", "Ann cited your item", "Ann linked to your item"]);
  });
});
