// "Insert link" and "Insert quote" inside a note of a Studio folder. Moved out of main.ts unchanged in behaviour; every dependency is injected (the picker, the Studio
// calls, the quote window, the editor, the notices), so each path is tested without Obsidian (tests/app/studioInsert.test.ts).
// Quoting follows reading: an item of a blyg the Studio does not read (`quotable === false`) can be neither quoted nor linked by these commands.
import { M } from "../publish/messages";
import type { Outcome } from "../publish/types";
import type { Quotable } from "../publish/items";
import type { StudioPick } from "../studio/picker";
import { writtenRef } from "../studio/picker";
import { quoteBlockOf, type QuoteChoice } from "./threadCommands";
import { TM } from "./threadMessages";

export interface StudioInsertDeps {
  /** The picker window; null when closed. */
  choose: () => Promise<StudioPick | null>;
  quotable: (pick: StudioPick) => Promise<Quotable>;
  /** The quote window: a passage or the whole item, `"link"` for a link alone, null when closed. */
  choosePassage: (quotable: Extract<Quotable, { ok: true }>) => Promise<QuoteChoice | "link" | null>;
  /** The id form of the whole item, as the note at `from` writes it (a note of the vault is written by name). */
  wholeRef: (pick: StudioPick, from: string) => string;
  /** The link text of a vault note as seen from `from`. */
  linkText: (path: string, from: string) => string;
  /** The editor: replace the selection, or put a block on its own lines at the cursor. */
  replaceSelection: (text: string) => void;
  putBlock: (block: string, choice: QuoteChoice) => void;
  notify: (text: string, ms: number) => void;
  show: (outcome: Outcome) => void;
}

/** `[[Name]]` for a note of the vault, `[[id | label]]` for any other item the Studio knows. `from` is the path of the note being written. */
export async function insertStudioLink(deps: StudioInsertDeps, from: string): Promise<void> {
  const picked = await deps.choose();
  if (!picked) return;
  if (picked.quotable === false) return void deps.notify(M.stubCannotQuote, 10000);
  deps.replaceSelection(`[[${deps.wholeRef(picked, from)}]]`);
  deps.notify(TM.studioLinkInserted, 5000);
}

/** The whole item or a passage of what readers see, from your own items or a blyg you read. */
export async function insertStudioQuote(deps: StudioInsertDeps, from: string): Promise<void> {
  const picked = await deps.choose();
  if (!picked) return;
  if (picked.quotable === false) return void deps.notify(M.stubCannotQuote, 10000);
  deps.notify(TM.reading, 3000);
  const quotable = await deps.quotable(picked);
  if (!quotable.ok) return void deps.show(quotable.outcome);
  const choice = await deps.choosePassage(quotable);
  if (!choice) return;
  if (choice === "link") {
    deps.replaceSelection(`[[${deps.wholeRef(picked, from)}]]`);
    deps.notify(TM.studioLinkInserted, 5000);
    return;
  }
  const block = quoteBlockOf(choice.kind === "whole" ? deps.wholeRef(picked, from) : writtenRef(picked, picked.path ? deps.linkText(picked.path, from) : ""), choice);
  if (!block.ok) return void deps.notify(block.reason === "cannot" ? TM.cannotQuote : TM.selectFirst, 8000);
  deps.putBlock(block.text, choice);
}
