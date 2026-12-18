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
  /** Previous (-1) or Next (1) in the list the post was opened from. The foot bar shows them on a phone (the header's own pair is hidden there). */
  step?(post: ReadingPost, delta: 1 | -1): void;
  /** Whether Previous or Next has somewhere to go. */
  canStep?(post: ReadingPost, delta: 1 | -1): boolean;
}

export class ReplyDock {
  private el: HTMLElement | null = null;
  constructor(private readonly root: HTMLElement, private readonly port: ReplyDockPort) {}

  /** Draw or refresh the dock for the open post; `quote`: a passage is selected (and can be quoted). */
  show(post: ReadingPost, quote: boolean): void {
    if (!this.el || !this.el.isConnected) {
      const el = this.root.createDiv({ cls: "blyg-reply-dock", attr: { role: "toolbar", "aria-label": "Reply" } });
      const stepBtn = (delta: 1 | -1): HTMLButtonElement => {
        const sb = el.createEl("button", { cls: `blyg-reply-dock-step blyg-reply-dock-${delta < 0 ? "prev" : "next"}`, text: delta < 0 ? "‹" : "›", attr: { "aria-label": delta < 0 ? "Previous" : "Next", title: delta < 0 ? "The post before this one" : "The post after this one" } });
        sb.addEventListener("pointerdown", (e) => e.preventDefault());
        sb.addEventListener("click", () => { const p = this.current; if (p) this.port.step?.(p, delta); });
        return sb;
      };
      if (this.port.step) stepBtn(-1);
      const b = el.createEl("button", { cls: "blyg-reply-dock-btn mod-cta", text: REPLY });
      if (this.port.step) stepBtn(1);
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
    for (const [cls, delta] of [[".blyg-reply-dock-prev", -1], [".blyg-reply-dock-next", 1]] as const) {
      const sb = this.el.querySelector<HTMLButtonElement>(cls);
      if (sb) sb.disabled = this.port.canStep?.(post, delta) !== true;
    }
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
