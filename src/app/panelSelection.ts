// The writing panel and a selection in the open note (#403). "New fragment" / "New thread" already move selected text into the new item and leave an embed behind;
// this tells the panel, so it can say so before the tap: the two buttons take the accent colour, one quiet line names what will happen, and a fragment that the
// selection would overflow is disabled with the reason (a thread takes it). Pure: the editor is read through `NewItemDeps.view`, the rules are the ones `newItem` uses.
import { extractionVerdict } from "./threadCommands";
import type { NewItemDeps } from "./noteCommands";

/** What the editor has selected, as far as the panel needs it. Null: nothing (or only blanks) is selected. */
export interface PanelSelection {
  /** Characters of the selection, trimmed: counted as `newItem` counts them against the fragment limit. */
  chars: number;
  words: number;
  /** Why the text could not be moved out of this note (an essay or page, a fragment), or null when it can. */
  refusal: "plain-route" | "fragment" | "published-fragment" | null;
  /** The fragment limit in characters. */
  cap: number;
}

export function readPanelSelection(deps: Pick<NewItemDeps, "view" | "routeMode" | "declaredKind" | "hasId" | "fragmentCharCap">): PanelSelection | null {
  const view = deps.view();
  const text = (view?.editor.getSelection() ?? "").trim();
  if (!view || text === "") return null;
  const verdict = extractionVerdict({ routeMode: deps.routeMode(view.path), kind: deps.declaredKind(view.path), hasId: deps.hasId(view.path) });
  return { chars: text.length, words: text.split(/\s+/).length, refusal: verdict.ok ? null : verdict.reason, cap: deps.fragmentCharCap() };
}

/** How the two writing buttons and the line under them look for this selection. */
export interface SelectionLook {
  /** The accent colour (Obsidian's call-to-action) on the button. */
  fragmentAccent: boolean;
  threadAccent: boolean;
  /** A disabled fragment button: the selection is longer than a fragment may be. */
  fragmentDisabled: boolean;
  /** The reserved line: "" with no selection. */
  line: string;
}

const number = (n: number): string => n.toLocaleString("en-US");

export function selectionLook(sel: PanelSelection | null): SelectionLook {
  if (sel === null) return { fragmentAccent: false, threadAccent: false, fragmentDisabled: false, line: "" };
  // A selection that cannot be moved out of this note is still refused on the tap, as before; the line says why so the tap is no surprise, and nothing is accented.
  if (sel.refusal !== null) return { fragmentAccent: false, threadAccent: false, fragmentDisabled: false, line: sel.refusal === "plain-route" ? "A selection cannot be moved out of an essay or page." : "A selection cannot be moved out of a fragment: make it a thread first." };
  const size = `${number(sel.words)} ${sel.words === 1 ? "word" : "words"}`;
  if (sel.chars > sel.cap) return { fragmentAccent: false, threadAccent: true, fragmentDisabled: true, line: `Extract selection · ${size} · too long for a fragment (${number(sel.chars)} of ${number(sel.cap)} characters). A thread takes it.` };
  return { fragmentAccent: true, threadAccent: true, fragmentDisabled: false, line: `Extract selection · ${size} · replaced here by an embed` };
}
