// #275: "Add author to address book": the author's name and blyg address as the reader has them, a handle to choose (a first guess is filled in), and one Add button. Nothing is sent until
// Add is tapped. Drawing only; what is asked is app/contactBook.ts. Plain text only.
import { Modal, Notice, Setting, type App } from "obsidian";
import { contactUrlOf, type ContactHost } from "../app/contactBook";
import { guessHandle, handleProblem } from "../studio/contacts";
import type { ReadingPost } from "../studio/reading";
import { authorOf } from "../digest/storyMeta";

export function openAddContact(app: App, host: ContactHost, post: ReadingPost): void {
  const book = host.contactBook();
  const url = contactUrlOf(post);
  if (book === null || url === null) return void new Notice("There is no Studio to add the contact to, or this post has no address.", 6000);
  const name = authorOf(post);
  const address: string = url;
  new (class extends Modal {
    private handle = guessHandle(name) || guessHandle(address);
    override onOpen(): void {
      const { contentEl } = this;
      this.setTitle("Add author to address book");
      contentEl.createDiv({ cls: "blyg-note", text: `${name} · ${address}` });
      contentEl.createDiv({ cls: "blyg-note", text: "Your Studio keeps the address book. Once someone is in it, typing @handle in an item links to them when you publish." });
      const problem = contentEl.createDiv({ cls: "blyg-note blyg-contact-problem" });
      const result = contentEl.createDiv({ cls: "blyg-note" });
      let add: HTMLButtonElement | null = null;
      const check = (): void => {
        const p = handleProblem(this.handle);
        problem.setText(p ?? "");
        if (add) add.disabled = p !== null;
      };
      new Setting(contentEl)
        .setName("Handle")
        .setDesc("Letters, digits, - and _. You type it after an @.")
        .addText((t) => {
          t.setValue(this.handle).onChange((v) => {
            this.handle = v.replace(/^@/, "").trim();
            check();
          });
          t.inputEl.setAttr("autocapitalize", "none");
          t.inputEl.setAttr("aria-label", "Handle");
        });
      new Setting(contentEl).addButton((b) => {
        b.setButtonText("Add").setCta().onClick(async () => {
          b.setDisabled(true);
          result.setText("Adding…");
          const got = await book.add({ handle: this.handle, name, url: address });
          if (!got.ok) {
            result.setText(got.message);
            return void b.setDisabled(false);
          }
          this.close();
          new Notice(got.value.resolved ? `Added @${got.value.contact.handle} to your address book.` : `Added @${got.value.contact.handle}. Your Studio could not read their blyg yet, so it may link them only after it can.`, 9000);
        });
        add = b.buttonEl;
      });
      check();
    }
    override onClose(): void {
      this.contentEl.empty();
    }
  })(app).open();
}
