// "Reply to an item" and "Make this thread a reply", path by path (src/app/replyCommands.ts). Before the slice this code sat inside main.ts and no test reached it.
import { describe, expect, it } from "vitest";
import { makeActiveThreadAReply, replyToItem, type ReplyCommandDeps, type ReplyFile } from "../../src/app/replyCommands";
import { TM } from "../../src/app/threadMessages";
import type { StudioPick } from "../../src/studio/picker";
import type { StubTarget } from "../../src/studio/stub";
import { stubLabel } from "../../src/studio/stub";

const FILE: ReplyFile = { path: "Blyg/Thread.md", extension: "md" };
const TARGET: StubTarget = { origin: "https://your-blyg.example.com/", id: "abc123fakeid", version: 2, label: "Your Blyg" };
const pick = (over: Partial<StudioPick> = {}): StudioPick => ({ source: "studio", id: "abc123fakeid", kind: "fragment", title: "T", detail: "d", label: "Your Blyg", quotable: true, ...over } as StudioPick);

function rig(over: Partial<ReplyCommandDeps<ReplyFile>> = {}) {
  const r = { notices: [] as string[], warns: [] as string[], made: [] as Array<{ body: string; target: StubTarget }>, written: [] as StubTarget[], refreshed: 0, chosenFor: [] as Array<ReplyFile | null>, deps: undefined as unknown as ReplyCommandDeps<ReplyFile> };
  r.deps = {
    hasStudio: () => true,
    hasStudioRoute: () => true,
    inStudioRoute: () => true,
    activeFile: () => FILE,
    kindOf: () => "thread",
    isPublished: () => false,
    choose: async (f) => (r.chosenFor.push(f), pick()),
    target: async () => ({ ok: true, target: TARGET }),
    wholeRef: (p) => `WHOLE(${p.id})`,
    createThread: async (body, target) => void r.made.push({ body, target }),
    writeTarget: async (_f, target) => void r.written.push(target),
    notify: (t) => void r.notices.push(t),
    warn: (l) => void r.warns.push(l),
    refreshPanels: () => void r.refreshed++,
    ...over,
  };
  return r;
}

describe("Reply to an item", () => {
  it("starts a thread that embeds the item, its reply target written", async () => {
    const r = rig();
    await replyToItem(r.deps);
    expect(r.made).toEqual([{ body: "![[WHOLE(abc123fakeid)]]\n\n", target: TARGET }]);
    expect(r.chosenFor).toEqual([FILE]);
  });
  it("works with no note open (the picker is told there is none)", async () => {
    const r = rig({ activeFile: () => null });
    await replyToItem(r.deps);
    expect(r.chosenFor).toEqual([null]);
    expect(r.made).toHaveLength(1);
  });
  it("an item of a blyg the Studio does not read: the thread starts empty, the reply is a link alone", async () => {
    const r = rig({ choose: async () => pick({ quotable: false }) });
    await replyToItem(r.deps);
    expect(r.made).toEqual([{ body: "", target: TARGET }]);
  });
  it("no Studio, or no Studio folder: says what to set up and opens no picker", async () => {
    for (const over of [{ hasStudio: () => false }, { hasStudioRoute: () => false }]) {
      const r = rig(over);
      await replyToItem(r.deps);
      expect(r.notices).toEqual([TM.replyNeedsStudio]);
      expect(r.chosenFor).toEqual([]);
    }
  });
  it("a closed picker does nothing", async () => {
    const r = rig({ choose: async () => null });
    await replyToItem(r.deps);
    expect([r.made, r.notices]).toEqual([[], []]);
  });
  it("a target the Studio cannot make: its message, no note", async () => {
    const r = rig({ target: async () => ({ ok: false, message: "Not found." }) });
    await replyToItem(r.deps);
    expect(r.notices).toEqual(["Not found."]);
    expect(r.made).toEqual([]);
  });
});

describe("Make this thread a reply", () => {
  it("writes the target into the note, says which item, and redraws the panels", async () => {
    const r = rig();
    await makeActiveThreadAReply(r.deps);
    expect(r.written).toEqual([TARGET]);
    expect(r.notices).toEqual([TM.replyMarked(stubLabel(TARGET))]);
    expect(r.refreshed).toBe(1);
    expect(r.made).toEqual([]); // the text is not touched, no note is made
  });
  it("refuses with no note, a note that is not markdown, no Studio, or a note outside a Studio folder", async () => {
    const files: Array<Partial<ReplyCommandDeps<ReplyFile>>> = [{ activeFile: () => null }, { activeFile: () => ({ path: "a.png", extension: "png" }) }, { hasStudio: () => false }, { inStudioRoute: () => false }];
    for (const over of files) {
      const r = rig(over);
      await makeActiveThreadAReply(r.deps);
      expect(r.notices).toEqual([TM.replyNeedsStudio]);
      expect(r.chosenFor).toEqual([]);
    }
  });
  it("only a thread can be a reply", async () => {
    for (const kind of ["fragment", undefined, 7]) {
      const r = rig({ kindOf: () => kind });
      await makeActiveThreadAReply(r.deps);
      expect(r.notices).toEqual([TM.replyNeedsThread]);
      expect(r.chosenFor).toEqual([]);
    }
  });
  it("a published thread is refused: the item it answers is part of its record", async () => {
    const r = rig({ isPublished: () => true });
    await makeActiveThreadAReply(r.deps);
    expect(r.notices).toEqual([TM.replyPublished]);
    expect(r.chosenFor).toEqual([]);
  });
  it("a closed picker leaves the note alone", async () => {
    const r = rig({ choose: async () => null });
    await makeActiveThreadAReply(r.deps);
    expect([r.written, r.notices, r.refreshed]).toEqual([[], [], 0]);
  });
  it("a target the Studio cannot make: its message, nothing written", async () => {
    const r = rig({ target: async () => ({ ok: false, message: "Not found." }) });
    await makeActiveThreadAReply(r.deps);
    expect(r.notices).toEqual(["Not found."]);
    expect(r.written).toEqual([]);
  });
  it("a write that fails is logged, the user is told, and the panels are still redrawn", async () => {
    const r = rig({ writeTarget: async () => { throw new Error("disk full"); } });
    await makeActiveThreadAReply(r.deps);
    expect(r.warns).toEqual(["writing blyg_stub_of failed: disk full"]);
    expect(r.notices).toEqual([TM.replyWriteFailed]);
    expect(r.refreshed).toBe(1);
  });
});
