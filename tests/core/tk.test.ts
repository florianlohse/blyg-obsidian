// Tests for src/core/tk.ts. The parser cases in the first four describe blocks are adapted from Blygger Studio's own test/tk.test.ts
// (https://github.com/blygger/blygger-studio, commit e09a818, MIT, Copyright (c) 2026 Venkatesh Rao): the upstream tests are the oracle for the grammar.
// The licence notice is kept in src/core/tk.ts.
import { describe, expect, it } from "vitest";
import {
  isValidModelToken,
  markImportedAround,
  markSelection,
  parseScopes,
  pasteInsertion,
  stripScopes,
  scopeAt,
  scopesWithin,
  setImpyrtModel,
  unwrapScope,
  wrapImpyrt,
} from "../../src/core/tk";

describe("parseScopes: grammar", () => {
  it("parses a block scope with output, standalone paragraph", () => {
    const md = `Intro.\n\n[TK]summarize the intro[=]A short summary.[/TK]\n\nOutro.`;
    const { scopes, errors } = parseScopes(md);
    expect(errors).toEqual([]);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.instruction).toBe("summarize the intro");
    expect(scopes[0]?.output).toBe("A short summary.");
    expect(scopes[0]?.block).toBe(true);
  });

  it("parses an inline scope mid-sentence as non-block", () => {
    const { scopes } = parseScopes(`As Einstein said, [TK]simplify[=]things are relative[/TK], apparently.`);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.block).toBe(false);
    expect(scopes[0]?.output).toBe("things are relative");
  });

  it("treats a scope at the very start or end of the document as block", () => {
    expect(parseScopes(`[TK]x[=]y[/TK]\n\nrest`).scopes[0]?.block).toBe(true);
    expect(parseScopes(`rest\n\n[TK]x[=]y[/TK]`).scopes[0]?.block).toBe(true);
  });

  it("a scope glued to adjacent prose on the same paragraph is inline, not block", () => {
    expect(parseScopes(`intro line\n[TK]x[=]y[/TK]\nmore text`).scopes[0]?.block).toBe(false);
  });

  it("a scope may span multiple lines", () => {
    const { scopes } = parseScopes(`[TK]summarize\nthis whole\nparagraph[=]done[/TK]`);
    expect(scopes[0]?.instruction).toBe("summarize\nthis whole\nparagraph");
  });

  it("an ungenerated scope (no [=]) has null output", () => {
    const { scopes } = parseScopes(`[TK]write something[/TK]`);
    expect(scopes[0]?.output).toBeNull();
    expect(scopes[0]?.instruction).toBe("write something");
  });

  it("parses multiple independent scopes in document order", () => {
    const { scopes } = parseScopes(`[TK]a[=]1[/TK] middle [TK]b[=]2[/TK]`);
    expect(scopes.map((s) => s.output)).toEqual(["1", "2"]);
  });

  it("detects a nested scope as an error and skips the outer one", () => {
    const md = `[TK]outer [TK]inner[=]x[/TK] still outer[=]y[/TK] tail [TK]z[=]w[/TK]`;
    const { scopes, errors } = parseScopes(md);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.reason).toMatch(/nested/);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.instruction).toBe("z");
  });

  it("reports an unterminated scope (missing [/TK])", () => {
    const { scopes, errors } = parseScopes(`[TK]never closed`);
    expect(scopes).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.reason).toMatch(/unterminated/);
  });

  it("no TK content yields no scopes and no errors", () => {
    expect(parseScopes("plain markdown, no TK here")).toEqual({ scopes: [], errors: [] });
  });

  it("an empty instruction is valid", () => {
    const ungenerated = parseScopes(`[TK][/TK]`).scopes[0];
    expect(ungenerated?.instruction).toBe("");
    expect(ungenerated?.output).toBeNull();
    const generated = parseScopes(`[TK][=]out[/TK]`).scopes[0];
    expect(generated?.instruction).toBe("");
    expect(generated?.output).toBe("out");
  });

  it("an instruction ending directly against [=] still splits cleanly", () => {
    const { scopes, errors } = parseScopes(`[TK]simplify: ![[abc]][=]output[/TK]`);
    expect(errors).toEqual([]);
    expect(scopes[0]?.instruction).toBe(`simplify: ![[abc]]`);
    expect(scopes[0]?.output).toBe("output");
  });
});

describe("parseScopes: impyrt (text generated elsewhere)", () => {
  it("[TK]impyrt=text[/TK] is an imported scope with no model", () => {
    const { scopes, errors } = parseScopes(`[TK]impyrt=pasted text[/TK]`);
    expect(errors).toEqual([]);
    expect(scopes[0]?.imported).toEqual({});
    expect(scopes[0]?.output).toBe("pasted text");
    expect(scopes[0]?.instruction).toBe("impyrt");
  });

  it("[TK]impyrt <model>=text[/TK] carries the model", () => {
    const s = parseScopes(`[TK]impyrt claude-opus-5-5=pasted[/TK]`).scopes[0];
    expect(s?.imported).toEqual({ model: "claude-opus-5-5" });
    expect(s?.output).toBe("pasted");
  });

  it("the keyword is case-insensitive and tabs may separate the model", () => {
    expect(parseScopes(`[TK]IMPYRT\tgpt-6=x[/TK]`).scopes[0]?.imported).toEqual({ model: "gpt-6" });
  });

  it("the first = ends the keyword, so the pasted text may contain =", () => {
    const s = parseScopes(`[TK]impyrt m=a = b == c[/TK]`).scopes[0];
    expect(s?.output).toBe("a = b == c");
    expect(s?.imported).toEqual({ model: "m" });
  });

  it("[TK]impyrt[=]… and [TK]impyrt <model>[=]… mean the same", () => {
    expect(parseScopes(`[TK]impyrt[=]x[/TK]`).scopes[0]).toMatchObject({ imported: {}, output: "x", instruction: "impyrt" });
    expect(parseScopes(`[TK]impyrt m[=]x[/TK]`).scopes[0]).toMatchObject({ imported: { model: "m" }, output: "x" });
  });

  it("a plain instruction scope is not imported", () => {
    expect(parseScopes(`[TK]summarize[=]x[/TK]`).scopes[0]?.imported).toBeUndefined();
  });

  it("outputStart points at the first character of the output", () => {
    const md = `a [TK]impyrt m=hello[/TK]`;
    const s = parseScopes(md).scopes[0];
    expect(s ? md.slice(s.outputStart ?? 0, s.end - 5) : "").toBe("hello");
  });
});

describe("parseScopes: code is text", () => {
  it("a [TK] in a fenced block is not a scope", () => {
    expect(parseScopes("```\n[TK]impyrt=x[/TK]\n```")).toEqual({ scopes: [], errors: [] });
  });

  it("a [TK] in inline code is not a scope", () => {
    expect(parseScopes("write `[TK]impyrt=x[/TK]` like this")).toEqual({ scopes: [], errors: [] });
  });

  it("a [TK] quoted in code inside a scope is text, not a nested scope", () => {
    const md = "[TK]impyrt=the grammar is `[TK]` and `[/TK]` here[/TK]";
    const { scopes, errors } = parseScopes(md);
    expect(errors).toEqual([]);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.output).toBe("the grammar is `[TK]` and `[/TK]` here");
  });
});

describe("parseScopes: block position with surrounding whitespace", () => {
  it("a scope followed by one trailing newline is still block", () => {
    expect(parseScopes("Intro.\n\n[TK]impyrt=Done.[/TK]\n").scopes[0]?.block).toBe(true);
  });
  it("a scope preceded by a leading newline is still block", () => {
    expect(parseScopes("\n[TK]impyrt=Done.[/TK]\n\nOutro.").scopes[0]?.block).toBe(true);
  });
  it("a scope followed by trailing spaces and blank lines is block", () => {
    expect(parseScopes("Intro.\n\n[TK]impyrt=Done.[/TK]  \n\n\n").scopes[0]?.block).toBe(true);
  });
  it("prose on the next line is still inline", () => {
    expect(parseScopes("Intro.\n\n[TK]impyrt=Done.[/TK]\nmore prose").scopes[0]?.block).toBe(false);
  });
});

describe("markImportedAround", () => {
  const sel = (text: string, a: string, b = a) => [text.indexOf(a), text.indexOf(b) + b.length] as const;

  it("wraps a plain selection, without a model", () => {
    const text = "one two three";
    const [s, e] = sel(text, "two");
    expect(markImportedAround(text, s, e, null)).toBe("one [TK]impyrt=two[/TK] three");
  });

  it("wraps a plain selection with a model", () => {
    const text = "one two three";
    const [s, e] = sel(text, "two");
    expect(markImportedAround(text, s, e, "gpt-6")).toBe("one [TK]impyrt gpt-6=two[/TK] three");
  });

  it("keeps whitespace at the edges of the selection outside the wrapper", () => {
    const text = "a  two words \nb";
    expect(markImportedAround(text, 1, text.indexOf("\nb"), null)).toBe("a  [TK]impyrt=two words[/TK] \nb");
  });

  it("leaves a scope inside the selection whole and wraps the stretches around it", () => {
    const text = "before [TK]impyrt=inner[/TK] after";
    const out = markImportedAround(text, 0, text.length, "m");
    expect(out).toBe("[TK]impyrt m=before[/TK] [TK]impyrt=inner[/TK] [TK]impyrt m=after[/TK]");
    expect(parseScopes(out).errors).toEqual([]);
  });

  it("a selection that starts inside a scope starts at that scope", () => {
    const text = "x [TK]impyrt=inner[/TK] tail";
    const start = text.indexOf("inner");
    const out = markImportedAround(text, start, text.length, null);
    expect(out).toBe("x [TK]impyrt=inner[/TK] [TK]impyrt=tail[/TK]");
  });

  it("text that starts with a list item at the start of a line begins on a line of its own, so the first bullet is a real bullet", () => {
    const text = "Intro.\n\n- one\n- two\n- three\n\nOutro.";
    const [s, e] = sel(text, "- one", "three");
    const out = markImportedAround(text, s, e, "gpt-6");
    expect(out).toBe("Intro.\n\n[TK]impyrt gpt-6=\n- one\n- two\n- three[/TK]\n\nOutro.");
    const scope = parseScopes(out).scopes[0];
    expect(scope?.output).toBe("\n- one\n- two\n- three");
    expect(scope?.block).toBe(true);
    expect(stripScopes(out)).toBe(text.replace("- one", "\n- one"));
  });

  it("a list marker in the middle of a line stays where it is", () => {
    const text = "see - one";
    expect(markImportedAround(text, 4, text.length, null)).toBe("see [TK]impyrt=- one[/TK]");
  });

  it("wrapImpyrt breaks the line only for a markdown block at the start of a line", () => {
    expect(wrapImpyrt("- a\n- b", "m", true)).toBe("[TK]impyrt m=\n- a\n- b[/TK]");
    expect(wrapImpyrt("1. a", null, true)).toBe("[TK]impyrt=\n1. a[/TK]");
    expect(wrapImpyrt("# Title", null, true)).toBe("[TK]impyrt=\n# Title[/TK]");
    expect(wrapImpyrt("- a", "m")).toBe("[TK]impyrt m=- a[/TK]");
    expect(wrapImpyrt("plain -dash", "m", true)).toBe("[TK]impyrt m=plain -dash[/TK]");
  });

  it("an all-whitespace selection changes nothing", () => {
    expect(markImportedAround("a   b", 1, 4, null)).toBe("a   b");
  });

  it("scopesWithin returns the scopes a selection touches", () => {
    const text = "[TK]impyrt=a[/TK] mid [TK]impyrt=b[/TK]";
    expect(scopesWithin(text, 0, 3)).toHaveLength(1);
    expect(scopesWithin(text, 0, text.length)).toHaveLength(2);
    expect(scopesWithin(text, 19, 21)).toHaveLength(0);
  });
});

describe("markSelection (checked)", () => {
  it("returns the new text for a good selection", () => {
    expect(markSelection("one two", 4, 7, "m")).toEqual({ ok: true, text: "one [TK]impyrt m=two[/TK]" });
  });

  it("refuses an empty selection", () => {
    expect(markSelection("one two", 3, 3, null)).toEqual({ ok: false, reason: "empty" });
    expect(markSelection("one two", 3, 4, null)).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses a selection that would leave the grammar broken (a stray [/TK] in the text)", () => {
    expect(markSelection("a [/TK] b", 0, 9, null)).toEqual({ ok: false, reason: "grammar" });
  });

  it("refuses a selection that cuts an unterminated opener into the result", () => {
    expect(markSelection("x [TK]open y", 0, 12, null)).toEqual({ ok: false, reason: "grammar" });
  });
});

describe("wrapImpyrt / setImpyrtModel / unwrapScope", () => {
  it("wraps with and without a model", () => {
    expect(wrapImpyrt("text", "claude-sonnet-5-5")).toBe("[TK]impyrt claude-sonnet-5-5=text[/TK]");
    expect(wrapImpyrt("text", null)).toBe("[TK]impyrt=text[/TK]");
  });

  it("changes the model of an impyrt scope and keeps the output byte for byte", () => {
    const md = "a\n\n[TK]impyrt old=x = y\n\nz[/TK]\n\nb";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    expect(setImpyrtModel(md, scope, "new")).toBe("a\n\n[TK]impyrt new=x = y\n\nz[/TK]\n\nb");
    expect(setImpyrtModel(md, scope, null)).toBe("a\n\n[TK]impyrt=x = y\n\nz[/TK]\n\nb");
  });

  it("adds a model to a scope that has none", () => {
    const md = "[TK]impyrt=x[/TK]";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    expect(setImpyrtModel(md, scope, "gpt-6")).toBe("[TK]impyrt gpt-6=x[/TK]");
  });

  it("rewrites the [=] spelling to the plain one", () => {
    const md = "[TK]impyrt old[=]x[/TK]";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    const out = setImpyrtModel(md, scope, "new");
    expect(out).toBe("[TK]impyrt new=x[/TK]");
    expect(parseScopes(out).scopes[0]?.output).toBe("x");
  });

  it("does not change a scope that is not imported", () => {
    const md = "[TK]summarize[=]x[/TK]";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    expect(setImpyrtModel(md, scope, "m")).toBe(md);
  });

  it("unwrapScope leaves the output alone in place", () => {
    const md = "a [TK]impyrt m=hello[/TK] b";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    expect(unwrapScope(md, scope)).toBe("a hello b");
  });

  it("unwrapScope of a scope with no output removes the scope", () => {
    const md = "a [TK]todo[/TK] b";
    const scope = parseScopes(md).scopes[0];
    if (!scope) throw new Error("no scope");
    expect(unwrapScope(md, scope)).toBe("a  b");
  });
});

describe("scopeAt", () => {
  const md = "x [TK]impyrt=abc[/TK] y";
  it("finds the scope under an offset, edges included", () => {
    expect(scopeAt(md, 2)?.output).toBe("abc");
    expect(scopeAt(md, 12)?.output).toBe("abc");
    expect(scopeAt(md, md.indexOf("[/TK]") + 5)?.output).toBe("abc");
  });
  it("finds none outside", () => {
    expect(scopeAt(md, 0)).toBeNull();
    expect(scopeAt(md, md.length)).toBeNull();
  });
});

describe("isValidModelToken", () => {
  it("accepts model ids", () => {
    for (const ok of ["claude-opus-5-5", "gpt-6.1-terra", "gemini-3.8-flash", "notebooklm", "a", "org/model:v1+x_y"]) expect(isValidModelToken(ok), ok).toBe(true);
  });
  it("refuses whitespace, brackets, = and empty or overlong values", () => {
    for (const bad of ["", " ", "a b", "a=b", "a[b", "a]b", "-leading", ".dot", "x".repeat(65), "ä", "a\nb"]) expect(isValidModelToken(bad), JSON.stringify(bad)).toBe(false);
  });
});

describe("pasteInsertion", () => {
  const w = "[TK]impyrt=P[/TK]";
  const at = (doc: string, from = doc.length, to = from) => {
    const p = pasteInsertion(doc, from, to, w);
    return doc.slice(0, p.from) + p.insert + doc.slice(p.to);
  };

  it("on an empty line a pasted list uses the line-start variant; mid-line the plain one", () => {
    const plain = wrapImpyrt("- a\n- b", "m");
    const block = wrapImpyrt("- a\n- b", "m", true);
    const onEmpty = pasteInsertion("A\n\nB", 2, 2, plain, block);
    expect(onEmpty.insert).toBe(`\n${block}\n`);
    expect(block).toContain("=\n- a");
    expect(pasteInsertion("A x", 2, 2, plain, block).insert).toBe(plain);
  });

  it("on an empty line between paragraphs becomes its own paragraph", () => {
    const doc = "A\n\nB";
    expect(at(doc, 2)).toBe(`A\n\n${w}\n\nB`);
    expect(parseScopes(at(doc, 2)).scopes[0]?.block).toBe(true);
  });

  it("on the empty last line under a paragraph adds the blank line before", () => {
    expect(at("A\n", 2)).toBe(`A\n\n${w}`);
  });

  it("on an empty line that already has a blank line above adds nothing before", () => {
    expect(at("A\n\n", 3)).toBe(`A\n\n${w}`);
  });

  it("in an empty document inserts the scope alone", () => {
    expect(at("", 0)).toBe(w);
  });

  it("inside a line stays inline and replaces the selection", () => {
    const doc = "one two three";
    expect(at(doc, 4, 7)).toBe(`one ${w} three`);
    expect(parseScopes(at(doc, 4, 7)).scopes[0]?.block).toBe(false);
  });

  it("a line with only spaces counts as empty", () => {
    const doc = "A\n  \nB";
    expect(parseScopes(at(doc, 3)).scopes[0]?.block).toBe(true);
  });

  it("an empty line right before text adds the blank line after", () => {
    const doc = "\nB";
    expect(at(doc, 0)).toBe(`${w}\n\nB`);
  });
});
