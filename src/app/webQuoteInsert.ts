// "Insert web quote": the quote window is opened on the open note's selection, and the block it makes is written into the note when the window is confirmed. The window
// outlives the editor view it was opened from, so the block is written only if that view is still the open one; otherwise nothing is inserted and the draft is kept.
// Moved out of main.ts unchanged in behaviour; the editor, the window and the notices are injected (tests/app/webQuoteInsert.test.ts).
import { endOf, planInsert, type Pos } from "../core/webQuote";

export interface WebQuoteEditor {
  getCursor: (which: "from" | "to") => Pos;
  getSelection: () => string;
  getValue: () => string;
  replaceRange: (text: string, from: Pos, to: Pos) => void;
  setCursor: (pos: Pos) => void;
}

export interface WebQuoteDeps {
  /** The open note's editor, whether it is in editing (source) view, and whether it is still the open view later; null when no note is open. */
  view: () => { editing: boolean; editor: WebQuoteEditor; stillOpen: () => boolean } | null;
  /** Open the window on the selected text; `insert` is called with the block when confirmed and answers whether it was written. */
  open: (selection: string, insert: (block: string) => boolean) => void;
  notify: (text: string) => void;
}

export function insertWebQuote(deps: WebQuoteDeps): void {
  const view = deps.view();
  if (!view || !view.editing) return void deps.notify("Open a note in editing view first. The quote is written into the open note.");
  const editor = view.editor;
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  deps.open(editor.getSelection(), (block) => {
    if (!view.stillOpen()) {
      deps.notify("The open note changed, so nothing was inserted. Your draft is kept.");
      return false;
    }
    const plan = planInsert(editor.getValue().split("\n"), from, to, block);
    editor.replaceRange(plan.text, plan.from, plan.to);
    editor.setCursor(endOf(plan.from, plan.text));
    return true;
  });
}
