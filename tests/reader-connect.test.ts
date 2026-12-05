// Hub #241, option A: before a Studio is connected the Reader tells the four steps and offers Check connection and Open plugin settings.
import { describe, expect, it, vi } from "vitest";
import { CONNECT_READER_STEPS, CONNECT_TITLE, drawConnectCard, reportText } from "../src/ui/readerConnect";
import { drawFeedStart } from "../src/ui/readerStart";
import type { ConnectionReport } from "../src/github/connection";

type Opts = { cls?: string; text?: string; attr?: Record<string, string> };
class FakeEl {
  kids: FakeEl[] = [];
  text: string;
  cls: string;
  disabled = false;
  handlers: Array<() => void> = [];
  constructor(public tag = "div", o: Opts = {}) { this.text = o.text ?? ""; this.cls = o.cls ?? ""; }
  private make(tag: string, o?: Opts): FakeEl { const e = new FakeEl(tag, o); this.kids.push(e); return e; }
  createDiv(o?: Opts): FakeEl { return this.make("div", o); }
  createEl(tag: string, o?: Opts): FakeEl { return this.make(tag, o); }
  createSpan(o?: Opts): FakeEl { return this.make("span", o); }
  setText(t: string): void { this.text = t; }
  addEventListener(_t: string, f: () => void): void { this.handlers.push(f); }
  all(): FakeEl[] { return [this, ...this.kids.flatMap((k) => k.all())]; }
  find(cls: string): FakeEl | undefined { return this.all().find((e) => e.cls.split(" ").includes(cls)); }
  click(): void { this.handlers.forEach((h) => h()); }
}
const el = (e: FakeEl): HTMLElement => e as unknown as HTMLElement;
const report = (ok: boolean, ...lines: string[]): ConnectionReport => ({ ok, lines: lines.map((text) => ({ level: ok ? "ok" : "error", text })) });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("the connect card", () => {
  it("tells the four steps, in order, under a title", () => {
    const col = new FakeEl();
    drawConnectCard(el(col), { again: () => {} });
    expect(col.find("blyg-reader-connect-title")?.text).toBe(CONNECT_TITLE);
    const steps = col.find("blyg-reader-connect-steps")?.kids.map((k) => k.text);
    expect(steps).toEqual([...CONNECT_READER_STEPS]);
    expect(steps).toHaveLength(4);
  });
  it("offers only the actions the host can do", () => {
    const none = new FakeEl();
    drawConnectCard(el(none), { again: () => {} });
    expect(none.find("blyg-reader-connect-check")).toBeUndefined();
    expect(none.find("blyg-reader-connect-settings")).toBeUndefined();
    const both = new FakeEl();
    drawConnectCard(el(both), { again: () => {}, check: async () => report(true), openSettings: () => {} });
    expect(both.find("blyg-reader-connect-check")?.text).toBe("Check connection");
    expect(both.find("blyg-reader-connect-settings")?.text).toBe("Open plugin settings");
  });
  it("Open plugin settings opens the settings tab", () => {
    const open = vi.fn();
    const col = new FakeEl();
    drawConnectCard(el(col), { again: () => {}, openSettings: open });
    col.find("blyg-reader-connect-settings")?.click();
    expect(open).toHaveBeenCalledTimes(1);
  });
  it("a passed check reads the list again; a failed one says why and does not", async () => {
    const again = vi.fn();
    const good = new FakeEl();
    drawConnectCard(el(good), { again, check: async () => report(true, "Connected.") });
    good.find("blyg-reader-connect-check")?.click();
    await flush();
    expect(again).toHaveBeenCalledTimes(1);

    const bad = new FakeEl();
    drawConnectCard(el(bad), { again, check: async () => report(false, "The address is missing.", "No token.") });
    const btn = bad.find("blyg-reader-connect-check");
    btn?.click();
    expect(bad.find("blyg-reader-connect-result")?.text).toBe("Checking…");
    expect(btn?.disabled).toBe(true);
    await flush();
    expect(again).toHaveBeenCalledTimes(1);
    expect(bad.find("blyg-reader-connect-result")?.text).toBe("The address is missing. No token.");
    expect(btn?.disabled).toBe(false);
  });
  it("a check that throws says the Studio could not be reached", async () => {
    const col = new FakeEl();
    drawConnectCard(el(col), { again: () => {}, check: () => Promise.reject(new Error("net")) });
    col.find("blyg-reader-connect-check")?.click();
    await flush();
    expect(col.find("blyg-reader-connect-result")?.text).toBe("The Studio could not be reached.");
  });
  it("reportText joins the lines as plain words", () => {
    expect(reportText(report(false, "A.", "B."))).toBe("A. B.");
  });
});

describe("the feed's start", () => {
  it("shows the card instead of the empty note when told no Studio is connected, and keeps the spinner while busy", () => {
    const idle = new FakeEl();
    drawFeedStart(el(idle), false, false, { again: () => {} });
    expect(idle.find("blyg-reader-connect")).toBeDefined();
    expect(idle.find("blyg-reader-note")).toBeUndefined();
    const busy = new FakeEl();
    drawFeedStart(el(busy), true, false, { again: () => {} });
    expect(busy.find("blyg-reader-connect")).toBeUndefined();
    expect(busy.find("blyg-reader-loading")).toBeDefined();
  });
  it("without the connect option the feed's start is unchanged", () => {
    const col = new FakeEl();
    drawFeedStart(el(col), false, false);
    expect(col.find("blyg-reader-note")?.text).toMatch(/nothing to show/);
    expect(col.find("blyg-reader-connect")).toBeUndefined();
  });
});

describe("connectFor", () => {
  it("offers the card only while the status is the not-connected message, with the host's actions", async () => {
    const { connectFor } = await import("../src/ui/readerConnect");
    const { readerNotConfigured } = await import("../src/app/readerMessages");
    const host = { checkConnection: async () => report(true), openSettings: () => {} };
    expect(connectFor("Updated 3 min ago", host, () => {})).toBeUndefined();
    const on = connectFor(readerNotConfigured, host, () => {});
    expect(on?.check).toBeDefined();
    expect(on?.openSettings).toBeDefined();
    expect(connectFor(readerNotConfigured, {}, () => {})?.check).toBeUndefined();
  });
});
