import { describe, expect, it } from "vitest";
import { CATCH_UP_NAMES, catchUpOf } from "../../src/digest/catchUp";
import { postFactsOf, shortHash } from "../../src/digest/reportFacts";
import type { ReadingPost } from "../../src/studio/reading";

// 2/3 follow-ups, item 4: "Catch up": posts written before the edition's day that reached this device during it and that the reader has not read. One pure function for the page and the report.
const SINCE = Date.parse("2030-03-09T07:00:00Z");
const UNTIL = Date.parse("2030-03-10T12:00:00Z");
const H = 3600_000;
const D = 24 * H;
const iso = (t: number): string => new Date(t).toISOString();
let n = 0;
const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s-fern", subscriptionTitle: "Fern Notes", origin: "https://fern.example.com/", remoteId: `p${String(++n).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: iso(UNTIL - 2 * H), created: iso(SINCE - 3 * D), isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});

describe("catchUpOf", () => {
  it("counts posts that arrived in the window, were written before its start and are unread, per blyg, the largest first", () => {
    const fern = [post(), post(), post({ version: 2, readVersion: 1 })]; // an unread newer version counts
    const moss = [post({ subscriptionId: "s-moss", subscriptionTitle: "Moss Log" })];
    expect(catchUpOf([...moss, ...fern], SINCE, UNTIL)).toEqual([
      { id: "s-fern", name: "Fern Notes", n: 3 },
      { id: "s-moss", name: "Moss Log", n: 1 },
    ]);
  });
  it("does not count a read post, a post created inside the window, a post that arrived before it, a post with no usable creation date, the owner's own, a withdrawn one", () => {
    const skipped = [
      post({ readVersion: 1 }),
      post({ created: iso(SINCE + 2 * H) }),
      post({ observedAt: iso(SINCE - H) }),
      post({ observedAt: iso(UNTIL + H) }),
      post({ created: null }), // effective time is observedAt: inside the window
      post({ created: iso(UNTIL + D) }), // a future date counts at import time: inside the window
      post({ own: true }),
      post({ withdrawn: true }),
      post({ subscriptionId: "" }),
    ];
    expect(catchUpOf(skipped, SINCE, UNTIL)).toEqual([]);
  });
  it("ties are ordered by name", () => {
    const rows = [post({ subscriptionId: "b", subscriptionTitle: "Beta" }), post({ subscriptionId: "a", subscriptionTitle: "Alpha" })];
    expect(catchUpOf(rows, SINCE, UNTIL).map((x) => x.name)).toEqual(["Alpha", "Beta"]);
  });
  it("shows at most CATCH_UP_NAMES names on the page (a constant)", () => expect(CATCH_UP_NAMES).toBe(2));
});

describe("the report's catch-up facts", () => {
  it("carries the total and the count per blyg hash, only for an edition with the creation-date rule", () => {
    const rows = [post(), post(), post({ subscriptionId: "s-moss" })];
    const on = postFactsOf(rows, SINCE, UNTIL, true);
    expect(on.catchUp).toEqual([{ blyg: shortHash("s-fern"), n: 2 }, { blyg: shortHash("s-moss"), n: 1 }].sort((a, b) => (a.blyg < b.blyg ? -1 : 1)));
    expect(postFactsOf(rows, SINCE, UNTIL, false).catchUp).toEqual([]);
  });
});
