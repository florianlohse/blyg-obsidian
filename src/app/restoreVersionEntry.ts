// #268: the command "Studio: restore an earlier version into this note" (feature `restore-version`). It works on the open note when it is one of your Studio items (it has a `blyg_id`):
// the Studio's published versions are listed, one is previewed against the note's text, and on confirmation only the note's text is replaced (src/app/restoreVersion.ts).
import { Notice, type App, type Plugin } from "obsidian";
import { stripFrontmatter } from "../core/frontmatter";
import { isBlygId } from "../core/ids";
import { obsidianNoteEdit, noteRefOf } from "../platform/obsidianVault";
import { confirmRestore, pickVersion } from "../ui/RestoreVersionModal";
import { restoreVersion } from "./restoreVersion";
import type { buildStudio } from "./run";

export interface RestoreEntryDeps {
  build: () => ReturnType<typeof buildStudio>;
}

export function registerRestoreVersion(plugin: Plugin, deps: RestoreEntryDeps): void {
  const { app } = plugin;
  plugin.addCommand({
    id: "restore-version",
    name: "Studio: restore an earlier version into this note",
    checkCallback: (checking) => {
      const id = activeItemId(app);
      if (id === null) return false;
      if (!checking) void run(app, deps, id);
      return true;
    },
  });
}

function activeItemId(app: App): string | null {
  const file = app.workspace.getActiveFile();
  const id: unknown = file ? app.metadataCache.getFileCache(file)?.frontmatter?.blyg_id : undefined;
  return typeof id === "string" && isBlygId(id) ? id : null;
}

async function run(app: App, deps: RestoreEntryDeps, id: string): Promise<void> {
  const file = app.workspace.getActiveFile();
  if (!file || file.extension !== "md") return void new Notice("Open the note of one of your items first.", 6000);
  const built = deps.build();
  if (!built.ok) return void new Notice(built.message, 8000);
  const { client } = built.studio;
  const edit = obsidianNoteEdit(app);
  const read = async (): Promise<string> => stripFrontmatter(await app.vault.read(file)); // the file as the replacement will see it
  try {
    await restoreVersion({
      versions: async () => {
        const got = await client.listItemVersions(id);
        if (got.kind === "ok") return { ok: true, versions: got.value.versions, complete: got.value.complete };
        return { ok: false, message: got.kind === "forbidden" ? "Your token cannot read versions. It needs the permission “owner:read”." : got.kind === "not-found" ? "The Studio does not know this item." : "message" in got ? got.message : "The versions could not be read." };
      },
      body: read,
      pick: (versions) => pickVersion(app, versions),
      confirm: (preview) => confirmRestore(app, preview),
      replace: (expected, replacement) => edit.replaceBody(noteRefOf(file), expected, replacement),
      notify: (text, ms) => void new Notice(text, ms),
    });
  } catch {
    new Notice("The Studio could not be reached. Nothing was changed.", 8000);
  }
}
