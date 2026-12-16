// #268: the two windows of "Restore an earlier version of this item": the list of versions, and the preview of what the note's text becomes. Drawing only; the flow is src/app/restoreVersion.ts.
import { Modal, SuggestModal, type App } from "obsidian";
import type { RestorePreview, VersionChoice } from "../app/restoreVersion";
import { drawDiffBlocks } from "./diffView";

const when = (iso: string): string => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : iso;
};

export function pickVersion(app: App, versions: VersionChoice[]): Promise<VersionChoice | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (v: VersionChoice | null): void => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    class VersionList extends SuggestModal<VersionChoice> {
      override getSuggestions(query: string): VersionChoice[] {
        const q = query.trim().toLowerCase();
        return q === "" ? versions : versions.filter((v) => `v${v.version} ${v.note ?? ""} ${v.contentMd.slice(0, 200)}`.toLowerCase().includes(q));
      }
      override renderSuggestion(v: VersionChoice, el: HTMLElement): void {
        el.createDiv({ text: `Version ${v.version} · ${when(v.publishedAt)}${v.note ? ` · ${v.note}` : ""}` });
        el.createEl("small", { text: v.contentMd.replace(/\s+/g, " ").slice(0, 140) });
      }
      override onChooseSuggestion(v: VersionChoice): void {
        settle(v);
      }
      override onClose(): void {
        super.onClose();
        window.setTimeout(() => settle(null), 100); // the choice may arrive just after the window closes
      }
    }
    const m = new VersionList(app);
    m.setPlaceholder("Pick the version to bring back into this note");
    m.open();
  });
}

export function confirmRestore(app: App, p: RestorePreview): Promise<boolean> {
  return new Promise((resolve) => {
    let decided = false;
    const decide = (v: boolean, modal: Modal): void => {
      decided = true;
      modal.close();
      resolve(v);
    };
    const m = new (class extends Modal {
      override onOpen(): void {
        const { contentEl } = this;
        this.setTitle(`Restore version ${p.version}`);
        contentEl.createDiv({ cls: "blyg-note", text: `The note's text becomes version ${p.version}: +${p.diff.addedWords} words, −${p.diff.removedWords} words. The note's properties stay and nothing is sent to the Studio; publishing is a separate step.` });
        drawDiffBlocks(contentEl.createDiv({ cls: "blyg-restore-diff" }), p.diff.blocks);
        const row = contentEl.createDiv({ cls: "blyg-modal-buttons" });
        row.createEl("button", { text: "Cancel" }).addEventListener("click", () => decide(false, this));
        row.createEl("button", { cls: "mod-warning", text: "Replace the note's text" }).addEventListener("click", () => decide(true, this));
      }
      override onClose(): void {
        this.contentEl.empty();
        if (!decided) resolve(false);
      }
    })(app);
    m.open();
  });
}
