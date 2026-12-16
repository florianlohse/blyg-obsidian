// #250: the window of "Related notes": the notes of your chosen folders that talk about the same things as the open post, with the words that matched. Drawing only (src/app/relatedNotes.ts).
import { Modal, type App } from "obsidian";
import type { RelatedHit, RelatedNotesHost } from "../app/relatedNotes";
import type { ReadingPost } from "../studio/reading";

export function openRelatedNotes(app: App, host: RelatedNotesHost, post: ReadingPost): void {
  const api = host.relatedNotes();
  if (!api) return;
  new (class extends Modal {
    override onOpen(): void {
      const { contentEl } = this;
      this.setTitle("Related notes");
      const note = contentEl.createDiv({ cls: "blyg-note", text: "Looking in the folders you chose… This stays on this device." });
      void api.find(post).then((got) => {
        if (!got.ok) return void note.setText(got.message);
        note.setText(got.hits.length === 0 ? "No note in your chosen folders shares words with this post." : "Notes in your chosen folders that share words with this post:");
        for (const hit of got.hits) this.row(contentEl, hit);
      });
    }
    private row(parent: HTMLElement, hit: RelatedHit): void {
      const b = parent.createEl("button", { cls: "blyg-related-row" });
      b.createDiv({ text: hit.name });
      b.createEl("small", { text: `${hit.folder === "" ? "" : `${hit.folder} · `}${hit.because.join(", ")}` });
      b.addEventListener("click", () => {
        this.close();
        void api.open(hit);
      });
    }
    override onClose(): void {
      this.contentEl.empty();
    }
  })(app).open();
}

/** The open post's button. */
export function drawRelatedButton(row: HTMLElement, post: ReadingPost, button: (parent: HTMLElement, text: string, run: () => void, opts?: { icon?: string; label?: string; title?: string; cls?: string }) => HTMLElement, open: () => void): void {
  if (post.withdrawn) return;
  button(row, "", open, { icon: "files", label: "Related notes in your vault", title: "Find notes in your chosen folders that share words with this post (stays on this device)", cls: "blyg-reader-related" });
}
