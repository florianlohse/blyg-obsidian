// #254: the one place the Daily's contents are written into a note, and only when the person taps "Save headlines and links to a note": a new note with each story's headline and a link
// to each post (src/digest/linksNote.ts). It never changes an existing note, never runs by itself, and is listed in tests/invariants/source-enforcers.test.ts as a place that makes notes.
import { Notice, normalizePath, type App } from "obsidian";
import { editionLinksNote } from "../digest/linksNote";
import type { LinksPage } from "../ui/digestMenu";

export async function saveEditionLinks(app: App, page: LinksPage): Promise<void> {
  try {
    const folder = app.fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? "").path;
    const pathOf = (name: string): string => normalizePath(`${folder === "/" ? "" : folder}/${name}.md`);
    const note = editionLinksNote(new Date(page.day), new Date(), page.stories, page.singles, (name) => app.vault.getAbstractFileByPath(pathOf(name)) !== null);
    const file = await app.vault.create(pathOf(note.name), note.text);
    new Notice(`Saved to “${file.basename}”.`, 6000);
    await app.workspace.getLeaf("tab").openFile(file);
  } catch {
    new Notice("The note could not be made. Nothing was saved.", 8000);
  }
}
