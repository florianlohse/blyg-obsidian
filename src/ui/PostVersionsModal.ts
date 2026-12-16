// #266: "Versions of this post": every version with its date and change note; a tap shows what that version changed (the words added and taken out against the one before).
// Drawing only: what is asked is src/app/postVersions.ts. Text only, never markup.
import { Modal, type App } from "obsidian";
import { hasVersions, type PostVersions } from "../app/postVersions";
import type { ReadingPost } from "../studio/reading";
import { drawDiffBlocks } from "./diffView";

const when = (iso: string): string => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : iso;
};

export function openPostVersions(app: App, api: PostVersions, post: ReadingPost): void {
  new (class extends Modal {
    override onOpen(): void {
      const { contentEl } = this;
      this.setTitle("Versions of this post");
      const note = contentEl.createDiv({ cls: "blyg-note", text: "Looking up the versions…" });
      void api.history(post).then((got) => {
        if (!got.ok) return void note.setText(got.message);
        note.setText(got.value.length === 0 ? "The Studio keeps no earlier versions of this post." : "Tap a version to see what it changed.");
        for (const row of got.value) {
          const item = contentEl.createDiv({ cls: "blyg-version-row" });
          const head = item.createEl("button", { cls: "blyg-version-head", text: `Version ${row.version}${row.current ? " (current)" : ""} · ${when(row.at)}${row.note ? ` · ${row.note}` : ""}${row.generated ? " · written by a model" : ""}` });
          const body = item.createDiv({ cls: "blyg-version-body" });
          let shown = false;
          head.addEventListener("click", () => {
            shown = !shown;
            body.empty();
            if (!shown) return;
            body.setText("Reading…");
            void api.changes(post, row.version).then((c) => {
              body.empty();
              if (!c.ok) return void body.setText(c.message);
              if (c.value.diff.identical) return void body.setText("This version changed no words.");
              body.createDiv({ cls: "blyg-note", text: c.value.first ? "The first version: all of its words." : `Changes since version ${row.version - 1}: +${c.value.diff.addedWords} words, −${c.value.diff.removedWords} words.` });
              drawDiffBlocks(body, c.value.diff.blocks);
            });
          });
        }
      });
    }
    override onClose(): void {
      this.contentEl.empty();
    }
  })(app).open();
}

/** The open post's button, only for a post that has an earlier version. */
export function drawVersionsButton(row: HTMLElement, post: ReadingPost, fetched: boolean, button: (parent: HTMLElement, text: string, run: () => void, opts?: { icon?: string; label?: string; title?: string; cls?: string }) => HTMLElement, open: () => void): void {
  if (hasVersions(post) && fetched) button(row, "", open, { icon: "history", label: "Versions of this post", title: "See the earlier versions of this post and what each changed", cls: "blyg-reader-versions" });
}
