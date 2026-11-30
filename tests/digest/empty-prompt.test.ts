import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
  class FakeEl {
    cls = new Set<string>();
    text = "";
    children: FakeEl[] = [];
    handlers: Array<() => void> = [];
    constructor(public tag = "div") {}
    addClass(c: string) {
      this.cls.add(c);
    }
    toggleClass(c: string, on: boolean) {
      if (on) this.cls.add(c);
      else this.cls.delete(c);
    }
    attrs: Record<string, string> = {};
    setAttr(k: string, v: string) {
      this.attrs[k] = v;
    }
    removeAttribute(k: string) {
      delete this.attrs[k];
    }
    private make(tag: string, o?: { cls?: string; text?: string }) {
      const el = new FakeEl(tag);
      if (o?.cls) o.cls.split(" ").forEach((c) => el.cls.add(c));
      if (o?.text) el.text = o.text;
      this.children.push(el);
      return el;
    }
    createDiv(o?: { cls?: string; text?: string }) {
      return this.make("div", o);
    }
    createSpan(o?: { cls?: string; text?: string }) {
      return this.make("span", o);
    }
    createEl(tag: string, o?: { cls?: string; text?: string }) {
      return this.make(tag, o);
    }
    addEventListener(_t: string, fn: () => void) {
      this.handlers.push(fn);
    }
    click() {
      this.handlers.forEach((h) => h());
    }
    empty() {
      this.children = [];
    }
    all(): FakeEl[] {
      return [this, ...this.children.flatMap((c) => c.all())];
    }
  }
  class ItemView {
    contentEl = new FakeEl();
    constructor(public leaf: unknown) {}
  }
  return { ItemView, setIcon: (el: { attrs?: Record<string, string> }, n: string) => void (el.attrs ??= {}, el.attrs["data-icon"] = n) };
});

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { ReadingPost } from "../../src/studio/reading";

// A device whose saved list holds none of today's posts (it was last opened days ago): the page asks for a Refresh instead of saying "Nothing new", says it is loading while the
// Refresh runs, and shows the posts when it answers. A Refresh that finds nothing says "Nothing new". Fake clock, fake Studio.
beforeEach(() => clearScrolls());
const NOW = Date.parse("2030-03-10T12:00:00");
const post = (id: string, text: string, at: number): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: id.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(at).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null,
});
type El = { text: string; cls: Set<string>; click(): void; all(): El[] };
const OLD = [post("old1", "A post from three days ago.", NOW - 3 * 86_400_000)];
const TODAY = [post("new1", "Harbour lanterns lit early this morning.", NOW - 3600_000)];

async function mount(refreshTo: ReadingPost[], hold?: { release: () => void }) {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts: OLD, mentions: [], savedAt: NOW }),
    refresh: () => new Promise((res) => {
      const done = () => res({ ok: true as const, list: { posts: refreshTo, mentions: [] } });
      if (hold) hold.release = done;
      else done();
    }),
    edition: () => Promise.resolve({ id: NOW - 5 * 3600_000, since: NOW - 29 * 3600_000, until: NOW }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
  };
  const view = new BlygDailyView({} as never, host);
  await view.onOpen();
  const root = (view as unknown as { contentEl: El }).contentEl;
  const texts = (): string[] => root.all().map((e) => e.text);
  const tap = (): void => root.all().find((e) => e.cls.has("blyg-daily-refresh"))?.click();
  const idle = async (): Promise<void> => void (await new Promise((r) => setTimeout(r, 0)), await new Promise((r) => setTimeout(r, 0)));
  return { texts, tap, idle };
}

describe("an edition page with none of today's posts on this device", () => {
  it("asks for a Refresh before one has run, not 'Nothing new'", async () => {
    const t = await mount(TODAY);
    expect(t.texts()).toContain("None of today's posts are on this device yet. Tap Refresh to load them.");
    expect(t.texts()).not.toContain("Nothing new in this edition yet.");
  });
  it("says it is loading while the Refresh runs, then shows the posts", async () => {
    const hold = { release: () => undefined };
    const t = await mount(TODAY, hold);
    t.tap();
    await t.idle();
    expect(t.texts()).toContain("Loading today's posts…");
    expect(t.texts()).not.toContain("None of today's posts are on this device yet. Tap Refresh to load them.");
    hold.release();
    await t.idle();
    expect(t.texts().some((x) => /Harbour lanterns lit early/.test(x))).toBe(true);
    expect(t.texts()).not.toContain("Loading today's posts…");
  });
  it("says 'Nothing new' when the Refresh finds no post of today either", async () => {
    const t = await mount(OLD);
    t.tap();
    await t.idle();
    expect(t.texts()).toContain("Nothing new in this edition yet.");
    expect(t.texts()).not.toContain("None of today's posts are on this device yet. Tap Refresh to load them.");
  });
});
