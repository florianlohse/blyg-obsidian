// What publishing can say about TK scopes without asking anyone (pure, feature `tk`). A Studio route sends the text unchanged: the Studio strips the grammar, wraps the
// text and writes `generated[]` itself. Locally the plugin only refuses what the Studio would refuse (a malformed scope, one with no output) and what would reach
// readers as raw brackets (an unmatched `[/TK]`), before any request; GitHub routes refuse a note that has a scope, because their site would show the tokens as text.
import { parseScopes, strayClosers, stripScopes } from "./tk";

export interface TkIssues {
  /** Malformed grammar, with the line (1-based) of the token. */
  errors: { line: number; reason: string }[];
  /** Lines (1-based) of scopes that hold no text (no output, or only blanks). */
  empty: number[];
}

const lineOf = (text: string, offset: number): number => {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) line++;
  return line;
};

export function tkIssues(text: string): TkIssues {
  if (!text.includes("[TK]") && !text.includes("[/TK]")) return { errors: [], empty: [] };
  const { scopes, errors } = parseScopes(text);
  // Closers left over after a parse error belong to the broken scope: only without a parse error is a leftover [/TK] reported on its own.
  const stray = errors.length > 0 ? [] : strayClosers(text);
  return {
    errors: [...errors.map((e) => ({ line: lineOf(text, e.at), reason: e.reason })), ...stray.map((at) => ({ line: lineOf(text, at), reason: "a [/TK] with no [TK] before it" }))].sort((a, b) => a.line - b.line),
    empty: scopes.filter((s) => (s.output ?? "").trim() === "").map((s) => lineOf(text, s.start)),
  };
}

/** Does the text hold a whole scope outside code? (A lone `[TK]` is a journalist's placeholder, not a scope, and is no reason to refuse.) */
export const hasTkScopes = (text: string): boolean => text.includes("[TK]") && parseScopes(text).scopes.length > 0;

/** The text as the Studio counts it for the fragment cap: every scope reduced to its output. */
export const textWithoutTkGrammar = (text: string): string => (text.includes("[TK]") ? stripScopes(text) : text);
