import { describe, expect, it, beforeEach } from "vitest";
import { showReaderMode } from "../../src/app/openReaderMode";
import { DIGEST_VIEW, FEED_VIEW, readerMode, useReaderMode } from "../../src/ui/readerMode";

// #448: "Open Feed" and "Open Daily" always show the mode they name, in the reader tab that is already open.
const root = {};
const mk = (type: string, sidebar = false) => ({ type, getRoot: () => (sidebar ? side : root), setViewState: async function (s: { type: string }) { this.type = s.type; } });
const side = {};
const setup = (leaves: Array<ReturnType<typeof mk>>) => {
  const made: Array<ReturnType<typeof mk>> = [];
  const calls: string[] = [];
  const app = {
    workspace: {
      rightSplit: side,
      getLeavesOfType: (t: string) => leaves.filter((l) => l.type === t),
      getLeaf: () => { const l = mk(""); made.push(l); leaves.push(l); return l; },
      revealLeaf: async () => void calls.push("reveal"),
      setActiveLeaf: () => void calls.push("active"),
    },
  };
  return { app: app as never, made, calls };
};

describe("showReaderMode (#448)", () => {
  let mode = "feed" as "feed" | "digest";
  beforeEach(() => { mode = "feed"; useReaderMode({ get: () => mode, set: (m) => void (mode = m) }); });
  it("switches the open Feed tab to the Daily and brings it forward, without a second tab", async () => {
    const feed = mk(FEED_VIEW);
    const { app, made, calls } = setup([feed]);
    await showReaderMode(app, "digest");
    expect(feed.type).toBe(DIGEST_VIEW);
    expect(made).toHaveLength(0);
    expect(calls).toEqual(["reveal", "active"]);
    expect(readerMode()).toBe("digest");
  });
  it("switches the open Daily tab back to the Feed", async () => {
    mode = "digest";
    useReaderMode({ get: () => mode, set: (m) => void (mode = m) });
    const daily = mk(DIGEST_VIEW);
    const { app, made } = setup([daily]);
    await showReaderMode(app, "feed");
    expect(daily.type).toBe(FEED_VIEW);
    expect(made).toHaveLength(0);
    expect(readerMode()).toBe("feed");
  });
  it("only focuses a tab that already shows the mode, and makes one tab when none is open; the sidebar reader is left alone", async () => {
    const feed = mk(FEED_VIEW);
    const a = setup([feed]);
    await showReaderMode(a.app, "feed");
    expect(feed.type).toBe(FEED_VIEW);
    const side1 = mk(FEED_VIEW, true);
    const b = setup([side1]);
    await showReaderMode(b.app, "digest");
    expect(side1.type).toBe(FEED_VIEW);
    expect(b.made).toHaveLength(1);
    expect(b.made[0]!.type).toBe(DIGEST_VIEW);
  });
});
