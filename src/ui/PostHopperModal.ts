// #264: "Hoppers for this post": a switch for each of your hoppers; a flip changes the Studio at once (one request) and is put back when the Studio refuses.
// Drawing only: what is asked is src/app/postHoppers.ts.
import { Modal, Notice, Setting, type App } from "obsidian";
import { hopperable, type PostHoppers } from "../app/postHoppers";
import { linkable } from "../app/readerLink";
import type { ReadingPost } from "../studio/reading";

export function openPostHoppers(app: App, api: PostHoppers, post: ReadingPost): void {
  new (class extends Modal {
    override onOpen(): void {
      const { contentEl } = this;
      this.setTitle("Hoppers for this post");
      const note = contentEl.createDiv({ cls: "blyg-note", text: "Looking up your hoppers…" });
      void api.list().then((got) => {
        if (!got.ok) return void note.setText(got.message);
        note.setText(got.value.length === 0 ? "The Studio has no hoppers yet. Make one in the Studio first." : "Switch a hopper on to put this post in it. The Studio changes at once.");
        for (const h of got.value) {
          const row = new Setting(contentEl).setName(h.name).setDesc("Checking…");
          row.addToggle((t) => {
            t.setDisabled(true);
            void api.holds(h, post).then((held) => {
              if (!held.ok) return void row.setDesc(held.message);
              row.setDesc(`${h.public ? "Public" : "Private"}${held.value.known ? "" : " · long hopper: it may already hold this post"}`);
              t.setValue(held.value.held).setDisabled(false).onChange((on) => {
                t.setDisabled(true);
                void api.set(h, post, on).then((done) => {
                  if (!done.ok) {
                    new Notice(done.message, 8000);
                    t.setValue(!on);
                  }
                  t.setDisabled(false);
                });
              });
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

/** The open post's own button (the thumb row, beside "Send to a note"): an icon, only for a post a hopper can hold. */
export function drawHopperButton(row: HTMLElement, post: ReadingPost, fetched: boolean, button: (parent: HTMLElement, text: string, run: () => void, opts?: { icon?: string; label?: string; title?: string; cls?: string }) => HTMLElement, open: () => void): void {
  if (hopperable(post, fetched)) button(row, "", open, { icon: "folder-plus", label: "Add this post to a hopper", title: "Put this post in one of your hoppers", cls: "blyg-reader-hopper" });
}

/** #270: the open post's "Link in a new post" button, beside the hopper button. */
export function drawLinkButton(row: HTMLElement, post: ReadingPost, fetched: boolean, button: (parent: HTMLElement, text: string, run: () => void, opts?: { icon?: string; label?: string; title?: string; cls?: string }) => HTMLElement, open: () => void): void {
  if (linkable(post) && fetched) button(row, "", open, { icon: "link", label: "Link to this post in a new post", title: "Start a new post that links to this one", cls: "blyg-reader-linkpost" });
}
