import { describe, expect, it } from "vitest";
import { hasTkScopes, textWithoutTkGrammar, tkIssues } from "../../src/core/tkPublish";

describe("tkIssues", () => {
  it("a well formed note has none", () => {
    expect(tkIssues("Intro\n\n[TK]impyrt m=text[/TK]\n\nEnd")).toEqual({ errors: [], empty: [] });
    expect(tkIssues("no grammar")).toEqual({ errors: [], empty: [] });
  });
  it("names an unterminated or nested scope with its line", () => {
    expect(tkIssues("a\nb [TK]impyrt=x").errors).toEqual([{ line: 2, reason: "unterminated scope (missing [/TK])" }]);
    const nested = tkIssues("a\n[TK]impyrt=x [TK]impyrt=y[/TK] z[/TK]").errors;
    expect(nested).toHaveLength(1);
    expect(nested[0]?.line).toBe(2);
    expect(nested[0]?.reason).toMatch(/nested/);
  });
  it("an unmatched [/TK] is an error too (readers would see the token)", () => {
    expect(tkIssues("a\n\nstray [/TK] here").errors).toEqual([{ line: 3, reason: "a [/TK] with no [TK] before it" }]);
  });
  it("tokens in code are text, not issues", () => {
    expect(tkIssues("see `[TK]` and `[/TK]`\n\n```\n[TK]\n```")).toEqual({ errors: [], empty: [] });
  });
  it("a scope with no output or only blanks is empty", () => {
    expect(tkIssues("[TK]write a haiku[/TK]\n\n[TK]impyrt=   [/TK]\n\n[TK]impyrt=ok[/TK]").empty).toEqual([1, 3]);
  });
});

describe("hasTkScopes", () => {
  it("true for a whole scope, false for a lone placeholder or code", () => {
    expect(hasTkScopes("a [TK]impyrt=x[/TK]")).toBe(true);
    expect(hasTkScopes("population [TK] people")).toBe(false);
    expect(hasTkScopes("`[TK]impyrt=x[/TK]`")).toBe(false);
    expect(hasTkScopes("plain")).toBe(false);
  });
});

describe("textWithoutTkGrammar", () => {
  it("counts only the output of a scope", () => {
    expect(textWithoutTkGrammar("a [TK]impyrt claude-opus-5-5=hello[/TK] b")).toBe("a hello b");
    expect(textWithoutTkGrammar("plain")).toBe("plain");
  });
});
