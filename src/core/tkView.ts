// How a TK scope looks in the editor and in Reading view, decided without any DOM (pure): the label and the plan of what to hide, mark and tint (feature `tk`).
import { parseScopes, type TkScope } from "./tk";

/** The disclosure the reader shows for generated text, said the same way here: a mark anyone can write, so it proves nothing. */
export const TK_TITLE = "Marked as generated text (a self-declared disclosure, not verified)";
/** At most this many scopes of one note are drawn (the rest stay as plain text). */
export const MAX_DRAWN_SCOPES = 200;
const CLOSE_LENGTH = "[/TK]".length;

/** The small label of a scope: "AI · <model>", "AI", "AI (Studio)" for a scope the Studio writes, or the warning for one with no output yet. */
export function tkLabel(scope: TkScope): string {
  if (scope.output === null) return `⚠ not generated yet: ${scope.instruction === "" ? "(no instruction)" : scope.instruction}`;
  if (scope.imported) return scope.imported.model ? `AI · ${scope.imported.model}` : "AI";
  return "AI (Studio)";
}

export type TkPlanItem =
  /** Not shown (the grammar around the text). */
  | { type: "hide"; from: number; to: number }
  /** A label before the text. */
  | { type: "label"; at: number; text: string; title: string; warn: boolean }
  /** The generated text itself (or the whole scope, while the cursor is inside it). */
  | { type: "mark"; from: number; to: number; block: boolean }
  /** The start of a line that belongs to a block scope. */
  | { type: "line"; at: number };

/**
 * What to draw in Live Preview. A scope the selection touches shows its grammar as it is (as Obsidian does for a link) and keeps the tint; any other scope hides
 * its grammar and shows a label. A scope with no output shows the warning in place of its text. A note with a parse error draws only the scopes that parsed.
 * `live` false (Source mode) draws nothing.
 */
export function tkLivePlan(text: string, selFrom: number, selTo: number, live: boolean): TkPlanItem[] {
  if (!live || !text.includes("[TK]")) return [];
  const out: TkPlanItem[] = [];
  const lineStarts: number[] = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  for (const scope of parseScopes(text).scopes.slice(0, MAX_DRAWN_SCOPES)) {
    const touched = selFrom <= scope.end && selTo >= scope.start;
    const label = tkLabel(scope);
    if (scope.block) {
      lineStarts.forEach((at, i) => {
        const lineEnd = (lineStarts[i + 1] ?? text.length + 1) - 1;
        if (lineEnd >= scope.start && at < scope.end) out.push({ type: "line", at });
      });
    }
    if (scope.output === null) {
      if (touched) out.push({ type: "mark", from: scope.start, to: scope.end, block: scope.block });
      else {
        out.push({ type: "hide", from: scope.start, to: scope.end });
        out.push({ type: "label", at: scope.start, text: label, title: TK_TITLE, warn: true });
      }
      continue;
    }
    const outputStart = scope.outputStart ?? scope.start;
    if (touched) {
      out.push({ type: "mark", from: scope.start, to: scope.end, block: scope.block });
      continue;
    }
    out.push({ type: "hide", from: scope.start, to: outputStart });
    out.push({ type: "label", at: scope.start, text: label, title: TK_TITLE, warn: false });
    if (scope.end - CLOSE_LENGTH > outputStart) out.push({ type: "mark", from: outputStart, to: scope.end - CLOSE_LENGTH, block: scope.block });
    out.push({ type: "hide", from: scope.end - CLOSE_LENGTH, to: scope.end });
  }
  return out;
}

/** One scope as Reading view sees it: where in the note it is, and what to take out of the rendered text. */
export interface TkReadingScope {
  scope: TkScope;
  label: string;
  /** The text of the opener (`[TK]impyrt m=`) to take out of the rendered text; "" for a scope that shows its warning instead. */
  opener: string;
}

/**
 * The scopes a rendered section touches. `from`/`to` are the offsets of the section in the whole note text. `startsHere` / `endsHere` say whether the section holds
 * the opening or the closing token (a block that spans several sections has it in the first and the last).
 */
export function tkReadingScopes(note: string, from: number, to: number): { item: TkReadingScope; startsHere: boolean; endsHere: boolean }[] {
  if (!note.includes("[TK]")) return [];
  return parseScopes(note)
    .scopes.slice(0, MAX_DRAWN_SCOPES)
    .filter((s) => s.start < to && s.end > from)
    .map((scope) => ({
      item: { scope, label: tkLabel(scope), opener: scope.output === null ? "" : note.slice(scope.start, scope.outputStart ?? scope.start) },
      startsHere: scope.start >= from,
      endsHere: scope.end <= to,
    }));
}

/** The offsets in `text` of the lines `lineStart`..`lineEnd` (as `getSectionInfo` gives them, 0-based, both included): where a rendered section sits in the note. */
export function sectionRange(text: string, lineStart: number, lineEnd: number): { from: number; to: number } {
  const lines = text.split("\n");
  let from = 0;
  for (let i = 0; i < lineStart && i < lines.length; i++) from += (lines[i] ?? "").length + 1;
  let to = from;
  for (let i = lineStart; i <= lineEnd && i < lines.length; i++) to += (lines[i] ?? "").length + 1;
  return { from, to: Math.min(to, text.length) };
}
