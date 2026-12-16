// #220 / #272: the consequence sheet before the Audience block changes anything: what changes for readers, in plain sentences, and two buttons. Drawing only (app/audience.ts has the words).
import { Modal, Setting, type App } from "obsidian";
import type { ConsequenceSheet } from "../app/audience";

class SheetModal extends Modal {
  private decided = false;
  constructor(app: App, private readonly sheet: ConsequenceSheet, private readonly resolve: (yes: boolean) => void) {
    super(app);
  }
  override onOpen(): void {
    this.setTitle(this.sheet.title);
    for (const line of this.sheet.lines) this.contentEl.createDiv({ cls: "blyg-note", text: line });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(this.sheet.confirm).setCta().onClick(() => this.finish(true)))
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(false)));
  }
  private finish(yes: boolean): void {
    if (this.decided) return;
    this.decided = true;
    this.resolve(yes);
    this.close();
  }
  override onClose(): void {
    if (!this.decided) {
      this.decided = true;
      this.resolve(false);
    }
    this.contentEl.empty();
  }
}

export function confirmSheet(app: App, sheet: ConsequenceSheet): Promise<boolean> {
  return new Promise((resolve) => new SheetModal(app, sheet, resolve).open());
}
