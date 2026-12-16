// #272: the panel's Audience block asks here to change the responses setting of the open note's item. Finds the item (the note's `blyg_id`), builds the Studio client, runs the steps in
// app/audienceChange.ts with the consequence sheet, and tells the panel to read the Studio again.
import { Notice, type App } from "obsidian";
import { isBlygId } from "../core/ids";
import { confirmSheet } from "../ui/AudienceModal";
import type { StudioResponsesMode } from "../studio/types";
import { changeResponses } from "./audienceChange";
import type { buildStudio } from "./run";

export interface AudienceEntryDeps {
  app: App;
  build: () => ReturnType<typeof buildStudio>;
  /** The panel must read the Studio's facts again. */
  done: () => void;
}

export async function setActiveResponses(deps: AudienceEntryDeps, to: StudioResponsesMode): Promise<void> {
  const file = deps.app.workspace.getActiveFile();
  const id: unknown = file ? deps.app.metadataCache.getFileCache(file)?.frontmatter?.blyg_id : undefined;
  if (typeof id !== "string" || !isBlygId(id)) return void new Notice("Open the note of one of your Studio items first.", 6000);
  const built = deps.build();
  if (!built.ok) return void new Notice(built.message, 8000);
  const result = await changeResponses({ client: built.studio.client, confirm: (sheet) => confirmSheet(deps.app, sheet), notify: (text, ms) => void new Notice(text, ms) }, id, to);
  if (result === "changed") deps.done();
}
