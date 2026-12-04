// hub 332: the reception footer belongs to the note being read or edited, never inside a transcluded note or a hover preview.
import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => ({ MarkdownRenderChild: class { constructor(public containerEl: unknown) {} register() {} } }));
const { registerReadingSection } = await import("../../src/marginalia/reading");
const { isEmbedHost } = await import("../../src/marginalia/embedHost");

type Fake = { closest(sel: string): unknown; createDiv: ReturnType<typeof vi.fn> };
const fakeEl = (insideEmbed: boolean): Fake => ({
  closest: (sel: string) => (insideEmbed && /markdown-embed|internal-embed|popover/.test(sel) ? {} : null),
  createDiv: vi.fn(() => ({ empty() {}, closest: () => null })),
});

function run(el: Fake, ctxContainer?: Fake): number {
  let processor: ((el: unknown, ctx: unknown) => void) | undefined;
  const plugin = { registerMarkdownPostProcessor: (fn: typeof processor) => (processor = fn) };
  registerReadingSection(plugin as never, { receptionFor: () => null, enabled: () => true, subscribe: () => () => {} });
  const children: unknown[] = [];
  processor?.(el, {
    sourcePath: "Own note.md",
    getSectionInfo: () => ({ text: "Body.", lineStart: 0, lineEnd: 0 }),
    addChild: (c: unknown) => children.push(c),
    ...(ctxContainer ? { containerEl: ctxContainer } : {}),
  });
  return children.length;
}

describe("reception widget and embeds (hub 332)", () => {
  it("isEmbedHost: embeds, popovers and null", () => {
    expect(isEmbedHost(fakeEl(true) as never)).toBe(true);
    expect(isEmbedHost(fakeEl(false) as never)).toBe(false);
    expect(isEmbedHost(null)).toBe(false);
  });
  it("Reading view: not mounted in a transcluded note", () => {
    const el = fakeEl(true);
    expect(run(el)).toBe(0);
    expect(el.createDiv).not.toHaveBeenCalled();
  });
  it("Reading view: not mounted when only the context container is an embed (element still detached)", () => {
    const el = fakeEl(false);
    expect(run(el, fakeEl(true))).toBe(0);
    expect(el.createDiv).not.toHaveBeenCalled();
  });
  it("Reading view: still mounted for the main note", () => {
    const el = fakeEl(false);
    expect(run(el)).toBe(1);
    expect(el.createDiv).toHaveBeenCalledOnce();
  });
});
