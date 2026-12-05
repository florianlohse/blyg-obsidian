// "Import from the Studio", path by path (src/app/studioImportFlow.ts). Before the slice this code sat inside main.ts and no test reached it.
import { describe, expect, it } from "vitest";
import { importFromStudio, type StudioImportDeps } from "../../src/app/studioImportFlow";
import { M } from "../../src/publish/messages";
import type { Outcome } from "../../src/publish/types";
import type { ImportListInfo } from "../../src/ui/ImportModal";
import type { Route } from "../../src/settings/schema";

const ROUTE = { vaultPrefix: "Studio/" } as unknown as Route;
const cand = (id: string) => ({ id, title: id }) as never;
type Scan = Awaited<ReturnType<StudioImportDeps["scan"]>>;
const scanOf = (ids: string[], skipped: Partial<{ withdrawn: number; unreadable: number; ignored: number }> = {}, complete = true): Scan =>
  ({ ok: true, scan: { candidates: ids.map(cand), skipped: { withdrawn: 0, unreadable: 0, ignored: 0, ...skipped } }, route: ROUTE, complete }) as unknown as Scan;
const created: Outcome = { status: "committed", notices: ["Created 1 note."] };

function rig(over: Partial<StudioImportDeps> = {}) {
  const r = { busy: false, notices: [] as string[], warns: [] as string[], shown: [] as Outcome[], asked: [] as ImportListInfo[], scans: [] as number[], saved: [] as Array<{ add: string[]; remove: string[] }>, made: [] as string[][], busyLog: [] as boolean[], refreshed: 0, deps: undefined as unknown as StudioImportDeps };
  r.deps = {
    busy: () => r.busy,
    setBusy: (b) => void (r.busyLog.push(b), (r.busy = b)),
    build: () => ({ ok: true, deps: { tag: "deps" } as never }),
    ignored: async () => new Set(["old"]),
    scan: async (_d, ignored) => (r.scans.push(ignored.size), scanOf(["a", "b"])),
    folders: () => [{ value: "Studio/", label: "Studio" }],
    choose: async (info) => (r.asked.push(info), { chosen: ["a"], ignore: [], folder: "Studio/" }),
    saveIgnored: async (c) => void r.saved.push(c),
    routeOf: () => ({ ok: true, route: ROUTE }),
    create: async (_d, chosen) => (r.made.push(chosen.map((c) => c.id)), created),
    notify: (t) => void r.notices.push(t),
    warn: (l) => void r.warns.push(l),
    show: (o) => void r.shown.push(o),
    refreshPanels: () => void r.refreshed++,
    ...over,
  };
  return r;
}

describe("Import from the Studio: before the window", () => {
  it("refuses while a publish or withdraw runs, touching nothing", async () => {
    const r = rig();
    r.busy = true;
    await importFromStudio(r.deps);
    expect(r.notices).toEqual(["Another publish or withdraw is still in progress. Finish or cancel it first."]);
    expect(r.scans).toEqual([]);
  });
  it("shows the outcome when the Studio is not set up, or when the scan fails", async () => {
    const refused: Outcome = { status: "refused", notices: ["No Studio."] };
    const a = rig({ build: () => ({ ok: false, outcome: refused }) });
    await importFromStudio(a.deps);
    expect(a.shown).toEqual([refused]);
    const failed: Outcome = { status: "failed", notices: ["Studio down."] };
    const b = rig({ scan: async () => ({ ok: false, outcome: failed }) });
    await importFromStudio(b.deps);
    expect(b.shown).toEqual([failed]);
    expect(b.asked).toEqual([]);
  });
  it("asks the scan to skip the ignore list, except when hidden items are shown", async () => {
    const r = rig();
    await importFromStudio(r.deps);
    expect(r.scans).toEqual([1]);
    const s = rig();
    await importFromStudio(s.deps, true);
    expect(s.scans).toEqual([0]);
  });
  it("nothing to offer: says so with the reasons, no window", async () => {
    const r = rig({ scan: async () => scanOf([], { withdrawn: 2, unreadable: 1 }, false) });
    await importFromStudio(r.deps);
    expect(r.asked).toEqual([]);
    expect(r.notices).toEqual([[M.studioImportNone, "2 withdrawn items are not offered.", "1 item could not be read and is not offered.", M.studioImportIncomplete].join(" ")]);
  });
  it("nothing to offer but hidden items exist: the window opens so they can be shown", async () => {
    const r = rig({ scan: async () => scanOf([], { ignored: 3 }), choose: async (i) => (r.asked.push(i), null) });
    await importFromStudio(r.deps);
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]).toMatchObject({ hidden: 3, hiddenShown: false, folder: "Studio/" });
  });
  it("the window gets the notes under the list and the singular wording for one", async () => {
    const r = rig({ scan: async () => scanOf(["a"], { withdrawn: 1 }) });
    await importFromStudio(r.deps);
    expect(r.asked[0]?.notes).toEqual(["1 withdrawn item is not offered."]);
  });
});

describe("Import from the Studio: the answer", () => {
  it("cancelled: nothing is saved or made", async () => {
    const r = rig({ choose: async () => null });
    await importFromStudio(r.deps);
    expect(r.notices).toEqual([M.studioImportCancelled]);
    expect([r.saved, r.made]).toEqual([[], []]);
  });
  it("'Show hidden items' scans again with nothing ignored, then imports what is chosen there", async () => {
    let first = true;
    const r = rig({ choose: async () => (first ? ((first = false), "show-hidden") : { chosen: ["b"], ignore: [], folder: "Studio/" }) });
    await importFromStudio(r.deps);
    expect(r.scans).toEqual([1, 0]);
    expect(r.made).toEqual([["b"]]);
  });
  it("saves the ignore list first, then makes only the chosen notes, with the lock held and the panels redrawn", async () => {
    const r = rig({ choose: async () => ({ chosen: ["a"], ignore: ["b"], folder: "Studio/" }) });
    await importFromStudio(r.deps);
    expect(r.saved).toEqual([{ add: ["b"], remove: ["a"] }]);
    expect(r.made).toEqual([["a"]]);
    expect(r.busyLog).toEqual([true, false]);
    expect(r.shown).toEqual([created]);
    expect(r.refreshed).toBe(1);
  });
  it("an ignore list that cannot be saved is logged and the import goes on", async () => {
    const r = rig({ saveIgnored: async () => { throw new Error("locked"); } });
    await importFromStudio(r.deps);
    expect(r.warns).toEqual(["saving the import's ignore list failed (ignored): locked"]);
    expect(r.made).toEqual([["a"]]);
  });
  it("nothing chosen: says how many are not offered again, makes nothing", async () => {
    const one = rig({ choose: async () => ({ chosen: [], ignore: ["a"], folder: "Studio/" }) });
    await importFromStudio(one.deps);
    expect(one.notices).toEqual(["Nothing imported. 1 item is not offered again."]);
    const two = rig({ choose: async () => ({ chosen: [], ignore: ["a", "b"], folder: "Studio/" }) });
    await importFromStudio(two.deps);
    expect(two.notices).toEqual(["Nothing imported. 2 items are not offered again."]);
    const none = rig({ choose: async () => ({ chosen: [], ignore: [], folder: "Studio/" }) });
    await importFromStudio(none.deps);
    expect(none.notices).toEqual([M.studioImportCancelled]);
    expect([one.made, two.made, none.made]).toEqual([[], [], []]);
  });
  it("a write that started while the window was open wins: nothing is made", async () => {
    const r = rig({ choose: async () => ((r.busy = true), { chosen: ["a"], ignore: [], folder: "Studio/" }) });
    await importFromStudio(r.deps);
    expect(r.made).toEqual([]);
    expect(r.busyLog).toEqual([]);
  });
  it("a folder that is not a Studio route is refused with its message", async () => {
    const r = rig({ routeOf: () => ({ ok: false, message: "Not a Studio folder." }) });
    await importFromStudio(r.deps);
    expect(r.shown).toEqual([{ status: "refused", notices: ["Not a Studio folder."] }]);
    expect(r.made).toEqual([]);
    expect(r.busyLog).toEqual([true, false]);
  });
  it("the lock is let go when making the notes throws", async () => {
    const r = rig({ create: async () => { throw new Error("vault gone"); } });
    await expect(importFromStudio(r.deps)).rejects.toThrow("vault gone");
    expect(r.busy).toBe(false);
  });
});
