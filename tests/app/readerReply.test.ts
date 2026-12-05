// The reader's Reply, path by path (src/app/readerReply.ts). Before the slice this code sat inside main.ts and no test reached it.
import { describe, expect, it } from "vitest";
import { createReaderReply, type ReaderReplyDeps } from "../../src/app/readerReply";
import { TM } from "../../src/app/threadMessages";
import type { ReadingPost } from "../../src/studio/reading";
import type { StubTarget } from "../../src/studio/stub";

const BLYG = "https://your-blyg.example.com/";
const held = (): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "Your Blyg", origin: BLYG, remoteId: "abc123fakeid", kind: "fragment", withdrawn: false, version: 3 } as ReadingPost);
const unfollowed = (): ReadingPost => ({ ...held(), subscriptionId: "", subscriptionTitle: "" });
const TARGET: StubTarget = { origin: BLYG, id: "abc123fakeid", version: 3, label: "Your Blyg" };
const QUOTABLE = { ok: true as const, id: "abc123fakeid", version: 3, kind: "fragment" as const, html: "<p>First line of the post.</p><p>Second line.</p>", text: "First line of the post.\nSecond line." };

interface Rig { deps: ReaderReplyDeps; notices: string[]; made: Array<{ body: string; target: StubTarget }>; shown: unknown[]; remembered: ReadingPost[][]; calls: string[] }

function rig(over: Partial<ReaderReplyDeps> = {}): Rig {
  const r: Rig = { notices: [], made: [], shown: [], remembered: [], calls: [], deps: undefined as unknown as ReaderReplyDeps };
  r.deps = {
    remember: (posts) => void r.remembered.push(posts),
    excerpt: () => "First line of the post.",
    target: async () => (r.calls.push("target"), { ok: true, target: TARGET }),
    quotable: async () => (r.calls.push("quotable"), QUOTABLE),
    choosePassage: async () => (r.calls.push("choose"), null),
    wholeRef: (pick) => `WHOLE(${pick.id})`,
    createThread: async (body, target) => void r.made.push({ body, target }),
    notify: (text) => void r.notices.push(text),
    show: (outcome) => void r.shown.push(outcome),
    ...over,
  };
  return r;
}

describe("Reply on a post of a blyg the reader holds", () => {
  it("without a selection: a thread that embeds the whole post, its target written", async () => {
    const r = rig();
    await createReaderReply(r.deps)(held());
    expect(r.made).toEqual([{ body: "![[WHOLE(abc123fakeid)]]\n\n", target: TARGET }]);
    expect(r.calls).toEqual(["target"]); // the item's text is not fetched for a whole-post reply
  });
  it("remembers the post before anything else is asked", async () => {
    const order: string[] = [];
    const r = rig({ remember: () => void order.push("remember"), target: async () => (order.push("target"), { ok: true, target: TARGET }) });
    await createReaderReply(r.deps)(held());
    expect(order).toEqual(["remember", "target"]);
  });
  it("a blank selection counts as none", async () => {
    const r = rig();
    await createReaderReply(r.deps)(held(), "   \n ");
    expect(r.made.map((m) => m.body)).toEqual(["![[WHOLE(abc123fakeid)]]\n\n"]);
    expect(r.calls).toEqual(["target"]);
  });
});

describe("Reply with text selected", () => {
  it("quotes exactly that passage when it is found in the item's text, with no quote window", async () => {
    const r = rig();
    await createReaderReply(r.deps)(held(), "Second line.");
    expect(r.calls).toEqual(["target", "quotable"]);
    expect(r.notices).toEqual([TM.reading]);
    expect(r.made).toHaveLength(1);
    expect(r.made[0]?.body).toContain("Second line.");
    expect(r.made[0]?.body).toContain("abc123fakeid");
    expect(r.made[0]?.body.endsWith("\n\n")).toBe(true);
    expect(r.made[0]?.target).toEqual(TARGET);
  });
  it("finds a selection whose spaces differ from the item's (a line break copied as a space)", async () => {
    const r = rig();
    await createReaderReply(r.deps)(held(), "post. Second");
    expect(r.calls).not.toContain("choose");
    expect(r.made).toHaveLength(1);
  });
  it("a selection that cannot be found says so and opens the window; the chosen passage is quoted", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "Second line." }) });
    await createReaderReply(r.deps)(held(), "words that are not there");
    expect(r.notices).toEqual([TM.reading, TM.selectionNotFound]);
    expect(r.made[0]?.body).toContain("Second line.");
  });
  it("the window closed: nothing is made", async () => {
    const r = rig({ choosePassage: async () => null });
    await createReaderReply(r.deps)(held(), "words that are not there");
    expect(r.made).toEqual([]);
  });
  it("the window's link button: a reply that embeds the whole post", async () => {
    const r = rig({ choosePassage: async () => "link" });
    await createReaderReply(r.deps)(held(), "words that are not there");
    expect(r.made).toEqual([{ body: "![[WHOLE(abc123fakeid)]]\n\n", target: TARGET }]);
  });
  it("the window's whole-post choice quotes the whole post", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "whole" }) });
    await createReaderReply(r.deps)(held(), "words that are not there");
    expect(r.made[0]?.body).toBe("![[abc123fakeid | Your Blyg]]\n\n");
  });
  it("a passage that cannot be quoted exactly: the notice says so and no note is made", async () => {
    const r = rig({ choosePassage: async () => ({ kind: "passage", selected: "see https://a.example/x_y_z_" }) });
    await createReaderReply(r.deps)(held(), "words that are not there");
    expect(r.made).toEqual([]);
    expect(r.notices.at(-1)).toBe(TM.cannotQuote);
  });
  it("the item's text cannot be read: the outcome is shown and nothing is made", async () => {
    const outcome = { status: "refused" as const, notices: ["The Studio is not reachable."] };
    const r = rig({ quotable: async () => ({ ok: false, outcome }) });
    await createReaderReply(r.deps)(held(), "Second line.");
    expect(r.shown).toEqual([outcome]);
    expect(r.made).toEqual([]);
  });
});

describe("Reply when the target cannot be found", () => {
  it("shows the Studio's message for ten seconds and makes nothing", async () => {
    const seen: Array<[string, number]> = [];
    const r = rig({ target: async () => ({ ok: false, message: "Studio not set up." }), notify: (t, ms) => void seen.push([t, ms]) });
    await createReaderReply(r.deps)(held(), "Second line.");
    expect(seen).toEqual([["Studio not set up.", 10000]]);
    expect(r.made).toEqual([]);
    expect(r.calls).toEqual([]); // no quote is fetched for a reply that has no target
  });
});

describe("Reply on a post of a blyg the reader does not follow", () => {
  it("is the stub alone: no quote body, and a selection is not sent anywhere", async () => {
    const r = rig();
    await createReaderReply(r.deps)(unfollowed(), "Second line.");
    expect(r.made).toEqual([{ body: "", target: TARGET }]);
    expect(r.calls).toEqual(["target"]); // never asks for the text of a post it may not quote
  });
  it("the pick handed to the Studio is not quotable and has no subscription", async () => {
    let picked: unknown;
    const r = rig({ target: async (pick) => ((picked = pick), { ok: true, target: TARGET }) });
    await createReaderReply(r.deps)(unfollowed());
    expect(picked).toMatchObject({ subscriptionId: null, quotable: false, id: "abc123fakeid" });
  });
});
