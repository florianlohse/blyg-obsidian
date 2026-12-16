// The vault's notes as the "Related notes" search sees them (src/app/relatedNotes.ts): a list, a read and an open. Reading only; nothing here writes.
import type { App } from "obsidian";
import type { VaultNotes } from "../app/relatedNotes";

export function obsidianVaultNotes(app: App): VaultNotes {
  return {
    notes: () => app.vault.getMarkdownFiles().map((f) => ({ path: f.path, name: f.basename })),
    read: async (path) => {
      const file = app.vault.getFileByPath(path);
      if (!file) throw new Error("gone");
      return app.vault.cachedRead(file);
    },
    open: async (path) => {
      const file = app.vault.getFileByPath(path);
      if (file) await app.workspace.getLeaf("tab").openFile(file);
    },
  };
}
