// "Reply" in the reader: what happens after the button is pressed. Moved out of main.ts unchanged in behaviour; every dependency is injected (the Studio calls,
// the quote window, the note maker, the notices), so each path is tested without Obsidian (tests/app/readerReply.test.ts).
// Order of work: remember the post (the new note shows its words at once), find the reply target, then either a whole-post reply or, when text was selected in
// a post the reader holds, a reply that quotes exactly that passage (a partial quote, protocol 10.2). Nothing is written to the vault unless the target was found.
import type { StubTarget } from "../studio/stub";
import type { StudioPick } from "../studio/picker";
import { writtenRef } from "../studio/picker";
import type { ReadingPost } from "../studio/reading";
import type { Quotable } from "../publish/items";
import type { Outcome } from "../publish/types";
import { replyPlan } from "./replyToPost";
import { passageFromSelection, quoteBlockOf, replyBody, type QuoteChoice } from "./threadCommands";
import { TM } from "./threadMessages";

export interface ReaderReplyDeps {
  /** Keep the post so the note this starts can show its words. */
  remember: (posts: ReadingPost[]) => void;
  /** A short excerpt of the post, used as the pick's title. */
  excerpt: (post: ReadingPost) => string;
  target: (pick: StudioPick) => Promise<{ ok: true; target: StubTarget } | { ok: false; message: string }>;
  quotable: (pick: StudioPick) => Promise<Quotable>;
  /** The quote window: the passage chosen in it, `"link"` for a link alone, or null when it was closed. */
  choosePassage: (quotable: Extract<Quotable, { ok: true }>) => Promise<QuoteChoice | "link" | null>;
  /** The id form of the whole post, as a note embeds it. */
  wholeRef: (pick: StudioPick) => string;
  /** A new thread note with this body, its reply target already written. */
  createThread: (body: string, target: StubTarget) => Promise<void>;
  notify: (text: string, ms: number) => void;
  show: (outcome: Outcome) => void;
}

export function createReaderReply(deps: ReaderReplyDeps): (post: ReadingPost, wanted?: string) => Promise<void> {
  return async (post, wanted) => {
    deps.remember([post]); // the note this starts shows this post's words at once
    const { pick, selection } = replyPlan(post, wanted, deps.excerpt(post));
    const target = await deps.target(pick);
    if (!target.ok) return void deps.notify(target.message, 10000);
    const ref = writtenRef(pick, "");
    // Text selected in the post: the reply quotes exactly that passage. The passage is cut from the item's own text, so it matches what the Studio checks;
    // when the selection cannot be found there, the quote window opens and the passage is chosen in it.
    if (selection !== undefined && selection.trim() !== "") {
      deps.notify(TM.reading, 3000);
      const quotable = await deps.quotable(pick);
      if (!quotable.ok) return void deps.show(quotable.outcome);
      let choice: QuoteChoice | "link" | null = null;
      const found = passageFromSelection(quotable.text, selection);
      if (found !== null) choice = { kind: "passage", selected: found };
      else {
        deps.notify(TM.selectionNotFound, 8000);
        choice = await deps.choosePassage(quotable);
      }
      if (choice === null) return;
      if (choice === "link") {
        await deps.createThread(replyBody(deps.wholeRef(pick)), target.target);
        return;
      }
      const block = quoteBlockOf(ref, choice);
      if (!block.ok) return void deps.notify(block.reason === "cannot" ? TM.cannotQuote : TM.selectFirst, 8000);
      await deps.createThread(`${block.text}\n\n`, target.target);
      return;
    }
    await deps.createThread(pick.quotable === false ? "" : replyBody(deps.wholeRef(pick)), target.target);
  };
}
