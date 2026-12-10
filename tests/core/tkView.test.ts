import { describe, expect, it } from "vitest";
import { parseScopes } from "../../src/core/tk";
import { tkLabel, tkLivePlan, tkReadingScopes, TK_TITLE } from "../../src/core/tkView";

const first = (md: string) => {
  const s = parseScopes(md).scopes[0];
  if (!s) throw new Error("no scope");
  return s;
};

describe("tkLabel", () => {
  it("names the model, or just AI", () => {
    expect(tkLabel(first("[TK]impyrt claude-opus-5-5=x[/TK]"))).toBe("AI · claude-opus-5-5");
    expect(tkLabel(first("[TK]impyrt=x[/TK]"))).toBe("AI");
  });
  it("a Studio-style scope says so; one with no output warns with its instruction", () => {
    expect(tkLabel(first("[TK]summarize[=]x[/TK]"))).toBe("AI (Studio)");
    expect(tkLabel(first("[TK]write a haiku[/TK]"))).toBe("⚠ not generated yet: write a haiku");
    expect(tkLabel(first("[TK][/TK]"))).toBe("⚠ not generated yet: (no instruction)");
  });
  it("the title says the mark is unverified", () => {
    expect(TK_TITLE).toMatch(/not verified/);
  });
});

describe("tkLivePlan", () => {
  const md = "Intro\n\n[TK]impyrt m=Hello\nworld[/TK]\n\nOutro";
  const open = md.indexOf("[TK]");
  const out = md.indexOf("Hello");
  const close = md.indexOf("[/TK]");

  it("draws nothing in Source mode or without a scope", () => {
    expect(tkLivePlan(md, 0, 0, false)).toEqual([]);
    expect(tkLivePlan("plain text", 0, 0, true)).toEqual([]);
  });

  it("hides the grammar, labels and marks the output of a scope the cursor is not in", () => {
    const plan = tkLivePlan(md, 0, 0, true);
    expect(plan).toContainEqual({ type: "hide", from: open, to: out });
    expect(plan).toContainEqual({ type: "hide", from: close, to: close + 5 });
    expect(plan).toContainEqual(expect.objectContaining({ type: "label", at: open, text: "AI · m", warn: false }));
    expect(plan).toContainEqual({ type: "mark", from: out, to: close, block: true });
  });

  it("a block tints each of its lines (both lines here), not the lines around it", () => {
    const lines = tkLivePlan(md, 0, 0, true).filter((p) => p.type === "line");
    expect(lines).toEqual([{ type: "line", at: open }, { type: "line", at: md.indexOf("world") }]);
  });

  it("the cursor or selection inside shows the raw grammar and keeps the tint", () => {
    for (const [a, b] of [[out + 2, out + 2], [open, open], [close + 5, close + 5], [0, md.length]] as const) {
      const plan = tkLivePlan(md, a, b, true);
      expect(plan.some((p) => p.type === "hide"), `${a}-${b}`).toBe(false);
      expect(plan).toContainEqual({ type: "mark", from: open, to: close + 5, block: true });
    }
  });

  it("an inline scope is not a block: no line items", () => {
    const plan = tkLivePlan("a [TK]impyrt=b[/TK] c", 0, 0, true);
    expect(plan.some((p) => p.type === "line")).toBe(false);
    expect(plan).toContainEqual(expect.objectContaining({ type: "mark", block: false }));
  });

  it("a scope with no output is replaced by the warning; raw while the cursor is in it", () => {
    const t = "x [TK]write a haiku[/TK] y";
    const plan = tkLivePlan(t, 0, 0, true);
    expect(plan).toContainEqual({ type: "hide", from: 2, to: 24 });
    expect(plan).toContainEqual(expect.objectContaining({ type: "label", warn: true }));
    expect(tkLivePlan(t, 5, 5, true).some((p) => p.type === "hide")).toBe(false);
  });

  it("a parse error draws nothing for the broken part: the raw text stays", () => {
    expect(tkLivePlan("a [TK] open and never closed", 0, 0, true)).toEqual([]);
    expect(tkLivePlan("[TK]a [TK]b[=]c[/TK] d[/TK]", 0, 0, true)).toEqual([]);
  });

  it("code is not a scope", () => {
    expect(tkLivePlan("`[TK]impyrt=x[/TK]`", 0, 0, true)).toEqual([]);
  });

  it("draws at most 200 scopes", () => {
    const many = Array.from({ length: 250 }, (_, i) => `[TK]impyrt=${i}[/TK]`).join(" ");
    expect(tkLivePlan(many, many.length, many.length, true).filter((p) => p.type === "label")).toHaveLength(200);
  });
});

describe("tkReadingScopes", () => {
  const md = "A\n\n[TK]impyrt m=one\n\ntwo[/TK]\n\nB";
  const secOne = [md.indexOf("[TK]"), md.indexOf("one") + 3] as const;
  const secTwo = [md.indexOf("two"), md.indexOf("[/TK]") + 5] as const;

  it("a block over two sections: the first holds the opener, the last the closer", () => {
    const a = tkReadingScopes(md, ...secOne);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ startsHere: true, endsHere: false, item: { label: "AI · m", opener: "[TK]impyrt m=" } });
    const b = tkReadingScopes(md, ...secTwo);
    expect(b[0]).toMatchObject({ startsHere: false, endsHere: true });
  });

  it("a section outside any scope gets nothing", () => {
    expect(tkReadingScopes(md, 0, 1)).toEqual([]);
    expect(tkReadingScopes("no scopes", 0, 5)).toEqual([]);
  });

  it("a scope with no output has no opener to take out", () => {
    expect(tkReadingScopes("[TK]todo[/TK]", 0, 13)[0]?.item.opener).toBe("");
  });
});
