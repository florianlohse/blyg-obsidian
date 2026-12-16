// The Daily's read look (DG18): posts already read stay where they are in a muted colour, a story whose posts are all read has its headline and summary muted too; and the one
// Refresh: it fetches, then writes only the missing texts when the automatic write is on (and sends nothing when it is off); the manual writes sit under "Advanced".
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
  class FakeEl {
    cls = new Set<string>();
    text = "";
    children: FakeEl[] = [];
    handlers: Array<() => void> = [];
    attrs: Record<string, string> = {};
    scrollTop = 0;
    isConnected = true;
    constructor(public tag = "div") {}
    addClass(c: string) { this.cls.add(c); }
    toggleClass(c: string, on: boolean) { if (on) this.cls.add(c); else this.cls.delete(c); }
    setAttr(k: string, v: string) { this.attrs[k] = v; }
    removeAttribute(k: string) { delete this.attrs[k]; }
    hasAttribute(k: string) { return k in this.attrs; }
    private make(tag: string, o?: { cls?: string; text?: string }) {
      const el = new FakeEl(tag);
      if (o?.cls) o.cls.split(" ").forEach((c) => el.cls.add(c));
      if (o?.text) el.text = o.text;
      this.children.push(el);
      return el;
    }
    createDiv(o?: { cls?: string; text?: string }) { return this.make("div", o); }
    createSpan(o?: { cls?: string; text?: string }) { return this.make("span", o); }
    createEl(tag: string, o?: { cls?: string; text?: string }) { return this.make(tag, o); }
    addEventListener(t: string, fn: () => void) { if (!/^(touch|context|toggle)/.test(t)) this.handlers.push(fn); }
    click() { this.handlers.forEach((h) => h()); }
    empty() { this.children = []; }
    prepend() { /* not needed */ }
    all(): FakeEl[] { return [this, ...this.children.flatMap((c) => c.all())]; }
  }
  class ItemView {
    contentEl = new FakeEl();
    constructor(public leaf: unknown) {}
  }
  return { ItemView, setIcon: () => undefined };
});

import { BlygDailyView, type DigestHost } from "../../src/ui/DigestView";
import { clearScrolls } from "../../src/digest/scrollMemory";
import type { ReadingPost } from "../../src/studio/reading";

beforeEach(() => clearScrolls());
const NOW = Date.parse("2030-03-10T12:00:00Z");
let n = 0;
const p = (over: Partial<ReadingPost>): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://one.example.com/", remoteId: `r${String(++n).padStart(5, "0")}`.padEnd(26, "x"), kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(NOW - 3600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: "<p>Hello there, a long enough sentence.</p>", contentMd: "", authorName: null, authorUrl: null, sourceUrl: null, ...over,
});
type El = { text: string; tag: string; cls: Set<string>; children: El[]; click(): void; all(): El[] };

async function mount(posts: ReadingPost[], over: Partial<DigestHost> = {}): Promise<{ root: El; view: BlygDailyView }> {
  const host: DigestHost = {
    loadList: () => Promise.resolve({ posts, mentions: [], savedAt: NOW }),
    edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW }),
    font: () => "serif",
    showFeed: () => Promise.resolve(),
    openPost: () => Promise.resolve(),
    openWeb: () => undefined,
    ...over,
  };
  const view = new BlygDailyView({} as never, host);
  await view.onOpen();
  return { root: (view as unknown as { contentEl: El }).contentEl, view };
}


describe("posts the edition names and this device does not hold (reader sync phase 4)", () => {
  const ref = { id: "missingpost".padEnd(26, "y"), sub: "s1" };
  it("fetches them by id, looks at the edition again with them in hand, and asks the Studio for no list", async () => {
    const a = p({ authorName: "Ann" });
    const b = p({ remoteId: ref.id, authorName: "Bo" });
    const seen: number[] = [];
    const asked: Array<Array<{ id: string; sub: string }>> = [];
    const { root } = await mount([a], {
      edition: (posts) => (seen.push(posts.length), Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW, ...(posts.some((x) => x.remoteId === ref.id) ? {} : { missing: 1, missingRefs: [ref] }) })),
      fetchMissing: (refs) => (asked.push([...refs]), Promise.resolve({ posts: [b], unresolved: [] })),
    });
    expect(asked).toEqual([[ref]]);
    expect(seen).toEqual([1, 2]);
    expect((root).all().some((e) => e.text.includes("Bo"))).toBe(true);
  });
  it("says plainly which posts could not be had, and why", async () => {
    const { root } = await mount([p({})], {
      edition: () => Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW, missing: 1, missingRefs: [ref] }),
      fetchMissing: () => Promise.resolve({ posts: [], unresolved: [{ ...ref, why: "not-imported" as const }] }),
    });
    expect(root.all().some((e) => /not in your Studio yet/.test(e.text))).toBe(true);
  });
  it("does nothing different when the host cannot fetch by id", async () => {
    let calls = 0;
    await mount([p({})], { edition: () => (calls++, Promise.resolve({ since: NOW - 6 * 3600_000, until: NOW, missing: 1, missingRefs: [ref] })) });
    expect(calls).toBe(1);
  });
});
