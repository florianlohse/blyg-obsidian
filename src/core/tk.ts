// TK scopes: the authoring grammar of Blygger Studio for text that was generated elsewhere and pasted in, `[TK]impyrt <model>=…[/TK]` (pure, no Obsidian API).
//
// Parts of this file are ported from Blygger Studio's `src/tk.ts` (parseScopes, the block rule, the impyrt detection, markImportedAround), upstream
// https://github.com/blygger/blygger-studio at commit e09a818, under the MIT licence:
//
//   MIT License
//   Copyright (c) 2026 Venkatesh Rao
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
//   THE SOFTWARE.
//
// What differs from upstream: the plugin has no `[=]`-instruction use of its own and no sources, so `sourceIds` is gone; code is found with the plugin's own
// `maskCode` instead of Studio's markdown-it based ranges; the helpers `wrapImpyrt`, `setImpyrtModel`, `unwrapScope`, `scopeAt`, `markSelection`,
// `pasteInsertion` and `isValidModelToken` are new.
import { maskCode } from "./links";

export interface TkScope {
  /** Index of the opening "[TK]" token. */
  start: number;
  /** Index just after the closing "[/TK]" token. */
  end: number;
  instruction: string;
  /** Text between the opener's "=" (or "[=]") and "[/TK]"; null when the scope has none yet. */
  output: string | null;
  /** Index right after the "=" / "[=]", where `output` begins; null when the scope has no output. */
  outputStart: number | null;
  /** True when the scope stands in a paragraph of its own (blank line or document edge before and after). */
  block: boolean;
  /** Set for an `impyrt` scope: text generated elsewhere. `model` only when the author wrote one. */
  imported?: { model?: string };
}

export interface TkParseError {
  at: number;
  reason: string;
}

const OPEN = "[TK]";
const CLOSE = "[/TK]";

/** `[TK]impyrt=text[/TK]` or `[TK]impyrt <model>=text[/TK]`: the first `=` ends the keyword, so the pasted text may contain `=`. Same pattern as Studio. */
const IMPYRT_INLINE = /^\s*impyrt(?:[ \t]+([^\s=]+))?[ \t]*=/i;
/** The `[=]` spelling: `[TK]impyrt[=]…`, `[TK]impyrt <model>[=]…`. */
const IMPYRT_INSTRUCTION = /^impyrt(?:[ \t]+(\S+))?$/i;

// Document edges count as blank lines even with stray whitespace or one newline between the scope and the edge.
const BLANK_BEFORE = /(^\s*|\n[ \t]*\n)[ \t]*$/;
const BLANK_AFTER = /^[ \t]*(\n[ \t]*\n|\s*$)/;

const isBlockPosition = (text: string, start: number, end: number): boolean => BLANK_BEFORE.test(text.slice(0, start)) && BLANK_AFTER.test(text.slice(end));

export const NESTED_SCOPE_REASON = "nested TK scopes are not supported: mark the text around the inner scope instead";

/**
 * Linear scan for `[TK]<instruction>[=]<output>[/TK]`. No nesting: a second "[TK]" before the enclosing "[/TK]" is an error and the outer scope is skipped.
 * A token inside code (fenced or inline) is text, also inside a scope.
 */
export function parseScopes(text: string): { scopes: TkScope[]; errors: TkParseError[] } {
  const scopes: TkScope[] = [];
  const errors: TkParseError[] = [];
  if (!text.includes(OPEN)) return { scopes, errors };
  const masked = maskCode(text);
  const find = (token: string, from: number): number => masked.indexOf(token, from);
  let i = 0;
  for (;;) {
    const open = find(OPEN, i);
    if (open === -1) break;
    const close = find(CLOSE, open + OPEN.length);
    if (close === -1) {
      errors.push({ at: open, reason: "unterminated scope (missing [/TK])" });
      break;
    }
    const nested = find(OPEN, open + OPEN.length);
    if (nested !== -1 && nested < close) {
      errors.push({ at: nested, reason: NESTED_SCOPE_REASON });
      i = close + CLOSE.length;
      continue;
    }
    const eq = find("[=]", open + OPEN.length);
    const hasEq = eq !== -1 && eq < close;
    const instrEnd = hasEq ? eq : close;
    let instruction = text.slice(open + OPEN.length, instrEnd).trim();
    let output: string | null = hasEq ? text.slice(eq + 3, close) : null;
    let outputStart: number | null = hasEq ? eq + 3 : null;
    let imported: TkScope["imported"];
    const inline = hasEq ? null : IMPYRT_INLINE.exec(text.slice(open + OPEN.length, close));
    const keyword = hasEq ? IMPYRT_INSTRUCTION.exec(instruction) : null;
    if (inline) {
      outputStart = open + OPEN.length + inline[0].length;
      output = text.slice(outputStart, close);
      instruction = "impyrt";
      imported = inline[1] ? { model: inline[1] } : {};
    } else if (keyword) {
      instruction = "impyrt";
      imported = keyword[1] ? { model: keyword[1] } : {};
    }
    const end = close + CLOSE.length;
    scopes.push({ start: open, end, instruction, output, outputStart, block: isBlockPosition(text, open, end), ...(imported ? { imported } : {}) });
    i = end;
  }
  return { scopes, errors };
}

/** The scopes a selection touches, whole: a scope it cuts into counts. */
export function scopesWithin(text: string, start: number, end: number): TkScope[] {
  return parseScopes(text).scopes.filter((s) => s.start < end && s.end > start);
}

/** The scope whose text holds `offset` (its first and last position count), or null. */
export function scopeAt(text: string, offset: number): TkScope | null {
  return parseScopes(text).scopes.find((s) => s.start <= offset && offset <= s.end) ?? null;
}

/** Positions of `[/TK]` tokens outside code that no scope accounts for. */
export function strayClosers(text: string): number[] {
  if (!text.includes(CLOSE)) return [];
  const masked = maskCode(text);
  const { scopes } = parseScopes(text);
  const out: number[] = [];
  for (let at = masked.indexOf(CLOSE); at !== -1; at = masked.indexOf(CLOSE, at + CLOSE.length)) {
    if (!scopes.some((s) => s.end - CLOSE.length === at)) out.push(at);
  }
  return out;
}

/** The model as a `<model>` part of the opener: a space and the token, or nothing. */
const modelPart = (model: string | null | undefined): string => (model ? ` ${model}` : "");

/** The opener of an imported scope: `[TK]impyrt <model>=`, or `[TK]impyrt=` with no model. */
export const impyrtOpener = (model: string | null | undefined): string => `${OPEN}impyrt${modelPart(model)}=`;

/** `[TK]impyrt <model>=text[/TK]`, or `[TK]impyrt=text[/TK]` with no model. `atLineStart`: the scope begins a line, so text that starts with a markdown block goes on a line of its own (see `startsBlock`). */
export function wrapImpyrt(text: string, model: string | null | undefined, atLineStart = false): string {
  return `${impyrtOpener(model)}${atLineStart && startsBlock(text) ? "\n" : ""}${text}${CLOSE}`;
}

/**
 * Text whose first line is a markdown block (list item, heading, quote, fence, table): behind the opener on the same line it would be plain text (a literal "- " as
 * the first bullet, and a list that starts one line late), so `wrapImpyrt` starts such text on a line of its own when the scope begins a line. Studio takes the output as written; the newline is part of it.
 */
export const startsBlock = (text: string): boolean => /^(?:[-*+][ \t]|\d{1,9}[.)][ \t]|#{1,6}[ \t]|>|```|~~~|\|)/.test(text);

/**
 * Wrap a selection as an imported scope. A selection that holds scopes keeps them whole and wraps each stretch around them on its own; whitespace between
 * stays outside any wrapper. A selection that only touches the inside of a scope starts at that scope.
 */
export function markImportedAround(text: string, start: number, end: number, model: string | null | undefined): string {
  const inside = scopesWithin(text, start, end);
  const from = Math.min(start, inside[0]?.start ?? start);
  let out = "";
  let at = from;
  const wrap = (a: number, b: number): string => {
    const part = text.slice(a, b);
    const lead = part.length - part.trimStart().length;
    const body = part.trim();
    const lineStart = text.lastIndexOf("\n", a + lead - 1) + 1;
    const atLineStart = text.slice(lineStart, a + lead).trim() === "";
    return body ? `${part.slice(0, lead)}${wrapImpyrt(body, model, atLineStart)}${part.slice(lead + body.length)}` : part;
  };
  for (const scope of inside) {
    if (scope.start > at) out += wrap(at, scope.start);
    out += text.slice(scope.start, scope.end);
    at = scope.end;
  }
  if (end > at) out += wrap(at, end);
  return text.slice(0, from) + out + text.slice(Math.max(end, at));
}

export type MarkResult = { ok: true; text: string } | { ok: false; reason: "empty" | "grammar" };

/** `markImportedAround`, checked: nothing to wrap is "empty"; a result whose grammar would be broken (a stray token inside the text) is "grammar" and not returned. */
export function markSelection(text: string, start: number, end: number, model: string | null | undefined): MarkResult {
  const next = markImportedAround(text, start, end, model);
  if (next === text) return { ok: false, reason: "empty" };
  const { errors } = parseScopes(next);
  if (errors.length > 0 || strayClosers(next).length > 0) return { ok: false, reason: "grammar" };
  return { ok: true, text: next };
}

/** Rewrite the opener of an imported scope with another model (null: none). The output stays byte for byte; the `[=]` spelling becomes the plain `=`. Other scopes: unchanged. */
export function setImpyrtModel(text: string, scope: TkScope, model: string | null | undefined): string {
  if (!scope.imported || scope.outputStart === null) return text;
  return `${text.slice(0, scope.start)}${impyrtOpener(model)}${text.slice(scope.outputStart)}`;
}

/** The scope replaced by its output alone (no output: nothing). */
export function unwrapScope(text: string, scope: TkScope): string {
  return text.slice(0, scope.start) + (scope.output ?? "") + text.slice(scope.end);
}

/**
 * A model name is one token: stricter than Studio's `[^\s=]+` on purpose, so a name can never hold `[`, `]` or `=` and break the opener.
 * Letters and digits first, then letters, digits and `. _ : / + -`, at most 64 characters.
 */
export function isValidModelToken(s: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,63}$/.test(s);
}

/**
 * Where and what to insert for "Paste as AI-generated": on a line that is empty (or only spaces) the scope becomes a paragraph of its own, with a blank line
 * before and after as needed, so it is a block (`wrappedBlock`, the variant for the start of a line, defaults to `wrapped`); anywhere else it replaces the selection and stays inline. `from`/`to` are offsets of the range to replace.
 */
export function pasteInsertion(doc: string, from: number, to: number, wrapped: string, wrappedBlock = wrapped): { from: number; to: number; insert: string } {
  const lineStart = from === 0 ? 0 : doc.lastIndexOf("\n", from - 1) + 1;
  const nl = doc.indexOf("\n", to);
  const lineEnd = nl === -1 ? doc.length : nl;
  const onEmptyLine = to <= lineEnd && doc.slice(lineStart, lineEnd).trim() === "";
  if (!onEmptyLine) return { from, to, insert: wrapped };
  let lead = "";
  if (lineStart > 0) {
    const prevStart = lineStart < 2 ? 0 : doc.lastIndexOf("\n", lineStart - 2) + 1;
    if (doc.slice(prevStart, lineStart - 1).trim() !== "") lead = "\n";
  }
  let trail = "";
  if (lineEnd < doc.length) {
    const nextEnd = doc.indexOf("\n", lineEnd + 1);
    if (doc.slice(lineEnd + 1, nextEnd === -1 ? doc.length : nextEnd).trim() !== "") trail = "\n";
  }
  return { from: lineStart, to: lineEnd, insert: `${lead}${wrappedBlock}${trail}` };
}

/** Every scope replaced by its output (the text Studio publishes, `stripToOutput` upstream): a scope with no output leaves nothing. */
export function stripScopes(text: string): string {
  let out = "";
  let last = 0;
  for (const s of parseScopes(text).scopes) {
    out += text.slice(last, s.start) + (s.output ?? "");
    last = s.end;
  }
  return out + text.slice(last);
}
