// A new note made, marked as a reply when it is one, and opened (src/app/openNewNote.ts). Before the slice this code sat inside main.ts.
import { describe, expect, it } from "vitest";
import { createNote, type OpenNewNoteDeps } from "../../src/app/openNewNote";
import { TM } from "../../src/app/threadMessages";
import { stubLabel, type StubTarget } from "../../src/studio/stub";

const REPLY: StubTarget = { origin: "https://your-blyg.example.com/", id: "abc123fakeid", version: 2, label: "Your Blyg" };

function rig(over: Partial<OpenNewNoteDeps<string>> = {}) {
  const r = { order: [] as string[], notices: [] as Array<[string, number]>, warns: [] as string[], made: [] as Array<[string, string]>, deps: undefined as unknown as OpenNewNoteDeps<string> };
  r.deps = {
    makeFile: async (kind, body) => (r.made.push([kind, body]), r.order.push("make"), "Blyg/New.md"),
    writeTarget: async () => void r.order.push("write"),
    open: async () => void r.order.push("open"),
    warn: (l) => void r.warns.push(l),
    notify: (t, ms) => void r.notices.push([t, ms]),
    ...over,
  };
  return r;
}

describe("a new note", () => {
  it("a fragment is made, opened and announced for six seconds", async () => {
    const r = rig();
    await createNote(r.deps, "fragment");
    expect(r.order).toEqual(["make", "open"]);
    expect(r.made).toEqual([["fragment", ""]]);
    expect(r.notices).toEqual([[TM.createdNote, 6000]]);
  });
  it("a thread has its own announcement", async () => {
    const r = rig();
    await createNote(r.deps, "thread");
    expect(r.notices).toEqual([[TM.created, 6000]]);
  });
  it("a note that cannot be made opens nothing and says nothing more (the maker has already said why)", async () => {
    const r = rig({ makeFile: async () => null });
    await createNote(r.deps, "thread", "body", REPLY);
    expect([r.order, r.notices]).toEqual([[], []]);
  });
});

describe("a new reply thread", () => {
  it("the target is written before the note opens, and the announcement names the item for ten seconds", async () => {
    const r = rig();
    await createNote(r.deps, "thread", "![[x]]\n\n", REPLY);
    expect(r.order).toEqual(["make", "write", "open"]);
    expect(r.notices).toEqual([[TM.replyStarted(stubLabel(REPLY)), 10000]]);
  });
  it("with no quote (an item the reader may not quote) the announcement says so", async () => {
    const r = rig();
    await createNote(r.deps, "thread", "", REPLY);
    expect(r.notices).toEqual([[TM.replyStartedNoQuote(stubLabel(REPLY)), 10000]]);
  });
  it("a target that cannot be written is logged and told, the note still opens", async () => {
    const r = rig({ writeTarget: async () => { throw new Error("locked"); } });
    await createNote(r.deps, "thread", "x", REPLY);
    expect(r.warns).toEqual(["writing blyg_stub_of failed: locked"]);
    expect(r.order).toEqual(["make", "open"]);
    expect(r.notices[0]).toEqual([TM.replyNotWritten, 10000]);
    expect(r.notices).toHaveLength(2);
  });
});
