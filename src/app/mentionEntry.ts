// #275: handle suggestions while typing `@` in a note of a Studio folder (feature `mention-suggest`). The list is the Studio's address book (read once, kept for the session by app/contactBook.ts);
// choosing one only writes `@handle` into the note: the Studio makes the link when the item is published. Nothing is sent from here, and nothing is shown for a Studio with no address book.
import { EditorSuggest, type App, type Editor, type EditorPosition, type EditorSuggestContext, type EditorSuggestTriggerInfo, type Plugin, type TFile } from "obsidian";
import { mentionTrigger } from "../editor/mentionTrigger";
import { suggestContacts, type StudioContact } from "../studio/contacts";
import type { ContactBook } from "./contactBook";

export interface MentionDeps {
  /** Is this note one that is published to a Studio (the folder's route is a Studio route)? */
  inStudioRoute: (path: string) => boolean;
  book: () => ContactBook | null;
}

class MentionSuggest extends EditorSuggest<StudioContact> {
  constructor(app: App, private readonly deps: MentionDeps) {
    super(app);
  }

  override onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    if (!file || !this.deps.inStudioRoute(file.path)) return null;
    const hit = mentionTrigger(editor.getLine(cursor.line), cursor.ch);
    if (!hit) return null;
    return { start: { line: cursor.line, ch: hit.at }, end: cursor, query: hit.query };
  }

  override async getSuggestions(context: EditorSuggestContext): Promise<StudioContact[]> {
    const book = this.deps.book();
    if (!book) return [];
    const got = await book.list();
    return got.ok && got.value !== null ? suggestContacts(got.value, context.query) : [];
  }

  override renderSuggestion(contact: StudioContact, el: HTMLElement): void {
    el.createSpan({ text: `@${contact.handle}` });
    if (contact.name !== "") el.createSpan({ cls: "blyg-mention-name", text: ` ${contact.name}` });
  }

  override selectSuggestion(contact: StudioContact): void {
    const ctx = this.context;
    if (!ctx) return;
    ctx.editor.replaceRange(`@${contact.handle}`, ctx.start, ctx.end);
  }
}

export function registerMentionSuggest(plugin: Plugin, deps: MentionDeps): void {
  plugin.registerEditorSuggest(new MentionSuggest(plugin.app, deps));
}
