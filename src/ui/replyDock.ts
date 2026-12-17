// The reader's foot bar: one large Reply button below the open post, always there (#503). It says "Reply with quote" while a passage of the post is selected.
// It is the primary action of the post; "Send to note" is the small grey link in the post's header. Drawn at the bottom, in the thumb zone, not part of the
// header, so the reading position does not move when the label changes. Text is set with textContent only.
import type { ReadingPost } from "../studio/reading";
import { liftAboveNavbar } from "./navbarLift";

export const REPLY = "Reply";
export const REPLY_QUOTE = "Reply with quote";

export interface ReplyDockPort {
  /** Why Reply is unavailable (a sentence for the tooltip), or null when it works. */
  disabled(post: ReadingPost): string | null;
  /** The tooltip while Reply works. */
  title(post: ReadingPost, quote: boolean): string;
  /** Do the reply (the same handler as the header's Reply). */
  reply(post: ReadingPost): void;
}

export class ReplyDock {
  private el: HTMLElement | null = null;
  constructor(private readonly root: HTMLElement, private readonly port: ReplyDockPort) {}

  /** Draw or refresh the dock for the open post; `quote`: a passage is selected (and can be quoted). */
  show(post: ReadingPost, quote: boolean): void {
    if (!this.el || !this.el.isConnected) {
      const el = this.root.createDiv({ cls: "blyg-reply-dock", attr: { role: "toolbar", "aria-label": "Reply" } });
      const b = el.createEl("button", { cls: "blyg-reply-dock-btn mod-cta", text: REPLY });
      // Keep the selection when the button is pressed (iOS clears it on a tap elsewhere otherwise); the reader also remembers the passage for a moment.
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("click", () => { const p = this.current; if (p && this.port.disabled(p) === null) this.port.reply(p); });
      this.el = el;
    }
    this.root.addClass("has-reply-dock");
    this.current = post;
    const b = this.el.querySelector<HTMLButtonElement>(".blyg-reply-dock-btn");
    if (b) {
      b.setText(quote ? REPLY_QUOTE : REPLY);
      b.disabled = this.port.disabled(post) !== null;
      b.setAttr("title", this.port.disabled(post) ?? this.port.title(post, quote));
    }
    this.el.toggleClass("is-quote", quote);
    liftAboveNavbar(this.root, this.el);
  }

  private current: ReadingPost | null = null;

  hide(): void {
    this.el?.remove();
    this.root.removeClass("has-reply-dock");
    this.el = null;
    this.current = null;
  }
}
