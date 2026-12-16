// #412: the open post's "TL;DR" button. One quiet button above the post, only when the AI layer is on and the post has enough words; a tap writes one summary, shown in a
// box that says it was generated (by which model) and is not the author's text. The post is not changed and not marked read; nothing is kept after the session. No lenses,
// no keep-to-note, no cache (decision of 2026-12-16). Text only. The asking is digest/tldr.ts.
import { tldrProvider } from "../digest/tldrPort";
import { tldrWorthIt } from "../digest/tldr";
import type { ReadingPost } from "../studio/reading";

/** Is there a button for this post? (The AI layer is on, and the post is long enough.) */
export function tldrAvailable(p: ReadingPost): boolean {
  const provider = tldrProvider();
  return provider !== null && provider.enabled() && tldrWorthIt(p);
}

export function drawTldr(into: HTMLElement, p: ReadingPost, stillOpen: () => boolean = () => true): void {
  if (!tldrAvailable(p)) return;
  const provider = tldrProvider();
  if (provider === null) return;
  const wrap = into.createDiv({ cls: "blyg-reader-tldr" });
  const btn = wrap.createEl("button", { cls: "blyg-linkbtn blyg-reader-tldr-btn", text: "TL;DR", attr: { title: "Ask your AI model for a short summary of this post. The post is sent to the provider you chose for the Daily." } });
  const out = wrap.createDiv({ cls: "blyg-reader-tldr-out" });
  btn.addEventListener("click", () => {
    btn.disabled = true;
    out.empty();
    out.createDiv({ cls: "blyg-note", text: "Writing a summary…" });
    void provider.summarise(p).then(
      (r) => {
        if (!wrap.isConnected || !stillOpen()) return;
        out.empty();
        if (r.status === "ok") {
          const box = out.createDiv({ cls: "blyg-reader-tldr-box" });
          box.createDiv({ cls: "blyg-reader-tldr-label", text: `Summary written by ${r.model}, not by the author` });
          box.createDiv({ cls: "blyg-reader-tldr-text", text: r.text });
          btn.setText("TL;DR again");
        } else out.createDiv({ cls: "blyg-note", text: r.note });
        btn.disabled = false;
      },
      () => {
        out.empty();
        out.createDiv({ cls: "blyg-note", text: "The summary could not be written." });
        btn.disabled = false;
      },
    );
  });
}
