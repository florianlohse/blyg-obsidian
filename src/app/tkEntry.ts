// "AI-generated blocks" (feature `tk`): commands, editor menu and model picker for marking text that was generated elsewhere as `[TK]impyrt <model>=…[/TK]`
// (the Blygger Studio grammar, src/core/tk.ts). These change only the text of the open note, in one editor transaction (one undo step). No network, no AI request.
import { Notice, type Editor, type EditorPosition, type Plugin } from "obsidian";
import { impyrtOpener, markSelection, parseScopes, pasteInsertion, scopeAt, wrapImpyrt } from "../core/tk";
import type { TkScope } from "../core/tk";
import type { TkSettings } from "../core/tkModels";
import { sectionRange } from "../core/tkView";
import { tkExtension } from "../editor/tkExtension";
import { pickTkModel } from "../ui/TkModelPicker";
import { transformSection } from "../ui/tkReading";

export interface TkEntryDeps {
  tk: () => TkSettings;
  /** Remember the model chosen last (saves the settings). */
  rememberModel: (id: string | null) => void;
  /** The text on the clipboard (tests pass their own); the default reads the system clipboard, only for "Paste as AI-generated…". */
  readClipboard?: () => Promise<string>;
}

export const TK_MESSAGES = {
  selectFirst: "Select the AI text first, or use “Paste as AI-generated…”.",
  nothingToMark: "There is no text in the selection to mark.",
  grammar: "This selection cannot be marked: it contains an unmatched [TK] or [/TK]. Nothing was changed.",
  clipboardEmpty: "The clipboard is empty or cannot be read here. Nothing was inserted.",
  noneHere: "There is no AI-generated block at the cursor.",
  notImported: "This block was generated in the Studio; its model is kept there and cannot be changed here.",
  broken: "This note has an unfinished or nested [TK] block. Fix it first, then try again.",
} as const;

const toOffset = (editor: Editor, pos: EditorPosition): number => editor.posToOffset(pos);

/** Replace the whole document range [from, to) with `insert` as ONE editor transaction (one undo step). */
function replaceRange(editor: Editor, from: number, to: number, insert: string): void {
  editor.transaction({ changes: [{ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text: insert }] });
}

export function registerTk(plugin: Plugin, deps: TkEntryDeps): void {
  const { app } = plugin;

  const askModel = async (): Promise<{ model: string | null } | undefined> => {
    const picked = await pickTkModel(app, deps.tk());
    if (picked) deps.rememberModel(picked.model);
    return picked;
  };

  const mark = async (editor: Editor): Promise<void> => {
    const sel = editor.getSelection();
    if (sel === "") return void new Notice(TK_MESSAGES.selectFirst, 6000);
    const from = toOffset(editor, editor.getCursor("from"));
    const to = toOffset(editor, editor.getCursor("to"));
    const picked = await askModel();
    if (!picked) return;
    // The text may have changed while the picker was open: re-read the selection and refuse if it moved.
    if (editor.getSelection() !== sel) return void new Notice("The selection changed. Nothing was marked.", 6000);
    const doc = editor.getValue();
    const result = markSelection(doc, from, to, picked.model);
    if (!result.ok) return void new Notice(result.reason === "empty" ? TK_MESSAGES.nothingToMark : TK_MESSAGES.grammar, 8000);
    // One change: only the stretch that differs, found by trimming the common head and tail.
    let head = 0;
    while (head < doc.length && head < result.text.length && doc[head] === result.text[head]) head++;
    let tail = 0;
    while (tail < doc.length - head && tail < result.text.length - head && doc[doc.length - 1 - tail] === result.text[result.text.length - 1 - tail]) tail++;
    replaceRange(editor, head, doc.length - tail, result.text.slice(head, result.text.length - tail));
  };

  const pasteMarked = async (editor: Editor): Promise<void> => {
    const clip = await (deps.readClipboard ?? (() => navigator.clipboard.readText()))().catch(() => "");
    const body = clip.replace(/\r\n?/g, "\n").trim();
    if (body === "") return void new Notice(TK_MESSAGES.clipboardEmpty, 6000);
    const picked = await askModel();
    if (!picked) return;
    const wrapped = wrapImpyrt(body, picked.model);
    const doc = editor.getValue();
    const test = parseScopes(wrapped);
    if (test.errors.length > 0 || test.scopes.length !== 1 || test.scopes[0]?.end !== wrapped.length) return void new Notice(TK_MESSAGES.grammar, 8000);
    const ins = pasteInsertion(doc, toOffset(editor, editor.getCursor("from")), toOffset(editor, editor.getCursor("to")), wrapped, wrapImpyrt(body, picked.model, true));
    replaceRange(editor, ins.from, ins.to, ins.insert);
  };

  /** The scope under the cursor, or a notice. */
  const scopeHere = (editor: Editor): { doc: string; scope: TkScope } | null => {
    const doc = editor.getValue();
    const scope = scopeAt(doc, toOffset(editor, editor.getCursor("head")));
    if (!scope) {
      new Notice(parseScopes(doc).errors.length > 0 ? TK_MESSAGES.broken : TK_MESSAGES.noneHere, 6000);
      return null;
    }
    return { doc, scope };
  };

  const changeModel = async (editor: Editor): Promise<void> => {
    const here = scopeHere(editor);
    if (!here) return;
    if (!here.scope.imported) return void new Notice(TK_MESSAGES.notImported, 8000);
    const picked = await askModel();
    if (!picked) return;
    // Re-find the scope: the text may have changed while the picker was open.
    const doc = editor.getValue();
    const scope = scopeAt(doc, toOffset(editor, editor.getCursor("head")));
    if (!scope?.imported || scope.start !== here.scope.start) return void new Notice("The block changed. Nothing was changed.", 6000);
    if (scope.outputStart === null) return;
    replaceRange(editor, scope.start, scope.outputStart, impyrtOpener(picked.model));
  };

  const remove = (editor: Editor): void => {
    const here = scopeHere(editor);
    if (!here) return;
    replaceRange(editor, here.scope.start, here.scope.end, here.scope.output ?? "");
  };

  plugin.addCommand({ id: "tk-mark-selection", name: "Mark selection as AI-generated…", editorCallback: (editor) => void mark(editor) });
  plugin.addCommand({ id: "tk-paste-marked", name: "Paste as AI-generated…", editorCallback: (editor) => void pasteMarked(editor) });
  plugin.addCommand({ id: "tk-change-model", name: "Change model of AI-generated block…", editorCallback: (editor) => void changeModel(editor) });
  plugin.addCommand({ id: "tk-remove-mark", name: "Remove AI-generated mark", editorCallback: (editor) => remove(editor) });

  // The editor menu (long press on a phone, right click on a desktop): a selection offers "Mark…", the cursor in a block offers "Change model…" and "Remove…".
  plugin.registerEvent(
    app.workspace.on("editor-menu", (menu, editor) => {
      const inScope = scopeAt(editor.getValue(), toOffset(editor, editor.getCursor("head")));
      if (inScope) {
        menu.addSeparator();
        if (inScope.imported) menu.addItem((i) => i.setTitle("Change model…").setIcon("bot").onClick(() => void changeModel(editor)));
        menu.addItem((i) => i.setTitle("Remove AI-generated mark").setIcon("eraser").onClick(() => remove(editor)));
      } else if (editor.getSelection().trim() !== "") {
        menu.addSeparator();
        menu.addItem((i) => i.setTitle("Mark as AI-generated…").setIcon("bot").onClick(() => void mark(editor)));
      }
    }),
  );

  // Rendering, in every folder: Live Preview (decorations) and Reading view (a post processor). Both only draw; the note's text is never changed.
  plugin.registerEditorExtension(tkExtension());
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    const info = ctx.getSectionInfo(el);
    transformSection(el, info ? { text: info.text, ...sectionRange(info.text, info.lineStart, info.lineEnd) } : null);
  });
}
