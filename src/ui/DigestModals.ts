// The two small questions the digest asks before it sends anything to an AI provider, .
// 1. Consent (once per provider host): one plain sentence, Agree / Cancel.
// 2. The one-line confirm of a manual run: stories, posts, requests, tokens, a rough cost, Send / Cancel.
// Closing a window any other way is Cancel. Plain text only (everything is put on the page as text).
import { Modal, Setting, type App } from "obsidian";
import { estimateLine, type Estimate } from "../digest/llm";

abstract class AskModal extends Modal {
  private answered = false;
  constructor(
    app: App,
    private readonly title: string,
    private readonly lines: readonly string[],
    private readonly yes: string,
    private readonly no: string,
    private readonly answer: (yes: boolean) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle(this.title);
    for (const line of this.lines) this.contentEl.createDiv({ text: line });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(this.yes).setCta().onClick(() => this.finish(true)))
      .addButton((b) => b.setButtonText(this.no).onClick(() => this.finish(false)));
  }

  private finish(yes: boolean): void {
    if (this.answered) return;
    this.answered = true;
    this.answer(yes);
    this.close();
  }

  override onClose(): void {
    this.finish(false);
    this.contentEl.empty();
  }
}

/** The consent sentence. `host` is the provider's host name (never a key, never a post). */
export const consentSentence = (host: string): string =>
  `The text of posts from blygs you follow is sent to ${host} to write the digest. You can see what was sent afterwards under Show what the digest sent.`;

export class DigestConsentModal extends AskModal {
  constructor(app: App, host: string, answer: (agree: boolean) => void) {
    super(app, "Use an AI model for the digest?", [consentSentence(host)], "Agree", "Cancel", answer);
  }
}

export class DigestConfirmModal extends AskModal {
  constructor(app: App, estimate: Estimate, answer: (send: boolean) => void) {
    super(app, "Write the digest?", [estimateLine(estimate), "The cost is a rough guess; the provider counts its own tokens."], "Send", "Cancel", answer);
  }
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "Digest time": a small window with the device's own time input (24-hour). Save gives "HH:MM"; Cancel or closing it any other way changes nothing (null). */
export class DigestTimeModal extends Modal {
  private done = false;
  constructor(app: App, private readonly current: string, private readonly answer: (time: string | null) => void) {
    super(app);
  }
  override onOpen(): void {
    this.setTitle("Digest time");
    this.contentEl.createDiv({ text: "A new edition starts at this time of day, on this device's clock. It is made when you first open the reader or the Daily after that time." });
    const input = this.contentEl.createEl("input", { cls: "blyg-time-input", attr: { type: "time", value: this.current, "aria-label": "Digest time" } });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Save").setCta().onClick(() => this.finish(TIME_RE.test(input.value) ? input.value : null)))
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(null)));
  }
  private finish(time: string | null): void {
    if (this.done) return;
    this.done = true;
    this.answer(time);
    this.close();
  }
  override onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }
}

/** #195: "Sources": every source of the edition with its post count and a switch; a source switched off is hidden on this page, for this edition only. Nothing is unfollowed. Changes apply when Done is tapped. */
export class DigestSourcesModal extends Modal {
  private readonly off: Set<string>;
  constructor(
    app: App,
    private readonly sources: ReadonlyArray<{ key: string; name: string; count: number }>,
    hidden: ReadonlySet<string>,
    private readonly apply: (hidden: Set<string>) => void,
  ) {
    super(app);
    this.off = new Set(hidden);
  }

  override onOpen(): void {
    this.setTitle("Sources");
    this.contentEl.createDiv({ cls: "blyg-daily-meta", text: "Hide a source on this page. It stays followed, and only this edition is affected." });
    for (const s of this.sources) {
      new Setting(this.contentEl)
        .setName(s.name)
        .setDesc(s.count === 1 ? "1 post" : `${s.count} posts`)
        .addToggle((t) => t.setValue(!this.off.has(s.key)).onChange((on) => (on ? this.off.delete(s.key) : this.off.add(s.key))));
    }
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Done").setCta().onClick(() => (this.apply(new Set(this.off)), this.close())))
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
