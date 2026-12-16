// A text diff drawn as plain text (the preview window's look: `blyg-diff-*`): changed stretches with their words marked, long unchanged stretches folded to their ends.
import type { DiffBlock } from "../core/diff";

const CONTEXT_LINES = 2;

export function drawDiffBlocks(parent: HTMLElement, blocks: readonly DiffBlock[]): void {
  for (const block of blocks) {
    if (block.kind === "same") {
      const lines = block.text.split("\n");
      parent.createDiv({ cls: "blyg-diff-same", text: lines.length > CONTEXT_LINES * 2 + 2 ? `${lines.slice(0, CONTEXT_LINES).join("\n")}\n…\n${lines.slice(-CONTEXT_LINES - 1).join("\n")}` : block.text });
      continue;
    }
    const change = parent.createDiv({ cls: "blyg-diff-change" });
    for (const op of block.ops) change.createSpan({ cls: op.type === "add" ? "blyg-diff-add" : op.type === "del" ? "blyg-diff-del" : undefined, text: op.text });
  }
}
