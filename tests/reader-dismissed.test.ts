// #444: Show dismissed on the Mentions tab: the hidden mentions are read when the switch is first turned on, listed with Restore, and a restore reads the mentions again.
import { describe, expect, it } from "vitest";
import { drawDismissed, type DismissedHost } from "../src/ui/readerDismissed";
import type { InboundMention } from "../src/studio/reading";

class El {
  kids: El[] = [];
  text = "";
  cls = "";
  attrs: Record<string, string> = {};
  handlers: Array<() => void> = [];
  disabled = false;
  constructor(public tag = "div", o?: { cls?: string; text?: string; attr?: Record<string, string> }) { this.cls = o?.cls ?? ""; this.text = o?.text ?? ""; this.attrs = o?.attr ?? {}; }
  createDiv(o?: { cls?: string; text?: string }): El { return this.createEl("div", o); }
  createEl(tag: string, o?: { cls?: string; text?: string; attr?: Record<string, string> }): El { const e = new El(tag, o); this.kids.push(e); return e; }
  addEventListener(_t: string, f: () => void): void { this.handlers.push(f); }
  click(): void { this.handlers.forEach((h) => h()); }
  all(): El[] { return [this, ...this.kids.flatMap((k) => k.all())]; }
  has(c: string): El | undefined { return this.all().find((e) => e.cls.split(" ").includes(c)); }
}
const m = (id: string): InboundMention => ({ id, targetItemId: "t", relation: "stub", status: "verified", hidden: true, sourceOrigin: "https://x.example", sourceId: "s", sourcePage: "https://x.example/p", sourceAuthorName: "Ana", firstSeen: "2026-12-01T00:00:00Z" });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function setup(list: InboundMention[] | null) {
  const log: string[] = [];
  let hiddenNow = list;
  const host: DismissedHost = {
    hiddenMentions: async () => (log.push("hidden"), hiddenNow),
    restoreMention: async (x) => (log.push(`restore:${x.id}`), (hiddenNow = (hiddenNow ?? []).filter((y) => y.id !== x.id)), { ok: true }),
  };
  const draw = (): El => {
    const col = new El();
    const tail = drawDismissed(col as unknown as HTMLElement, host, () => log.push("redraw"), () => log.push("reload"));
    tail();
    return col;
  };
  return { host, log, draw, drawWith: (col: El) => drawDismissed(col as unknown as HTMLElement, host, () => log.push("redraw"), () => log.push("reload")) };
}

describe("dismissed mentions (#444)", () => {
  it("offers a switch, reads nothing until it is on, then lists the hidden mentions with Restore", async () => {
    const t = setup([m("a"), m("b")]);
    const col = new El();
    t.drawWith(col)();
    expect(col.has("blyg-reader-dismissed-toggle")?.text).toBe("Show dismissed");
    expect(col.has("blyg-reader-dismissed")).toBeUndefined();
    expect(t.log).toEqual([]);
    col.has("blyg-reader-dismissed-toggle")!.click();
    await flush();
    expect(t.log).toEqual(["hidden", "redraw"]);
    const col2 = new El();
    t.drawWith(col2)();
    expect(col2.has("blyg-reader-dismissed-toggle")?.text).toBe("Hide dismissed");
    expect(col2.all().filter((e) => e.cls.includes("blyg-reader-restore"))).toHaveLength(2);
    expect(col2.has("blyg-reader-cardtitle")?.text).toBe("Ana replied to you · " + col2.has("blyg-reader-cardtitle")!.text.split(" · ")[1]);
  });
  it("Restore shows the mention again and reads the mentions from the Studio again", async () => {
    const t = setup([m("a")]);
    const col = new El();
    t.drawWith(col)();
    col.has("blyg-reader-dismissed-toggle")!.click();
    await flush();
    const col2 = new El();
    t.drawWith(col2)();
    col2.has("blyg-reader-restore")!.click();
    await flush();
    expect(t.log).toEqual(["hidden", "redraw", "restore:a", "redraw", "reload"]);
    const col3 = new El();
    t.drawWith(col3)();
    expect(col3.has("blyg-reader-note")?.text).toBe("No dismissed mentions.");
  });
  it("says so when the Studio cannot be read, and draws nothing where the host has no such capability", async () => {
    const t = setup(null);
    const col = new El();
    t.drawWith(col)();
    col.has("blyg-reader-dismissed-toggle")!.click();
    await flush();
    const col2 = new El();
    t.drawWith(col2)();
    expect(col2.has("blyg-reader-note")?.text).toMatch(/could not be reached/);
    const bare = new El();
    drawDismissed(bare as unknown as HTMLElement, {}, () => undefined, () => undefined)();
    expect(bare.kids).toHaveLength(0);
  });
});
