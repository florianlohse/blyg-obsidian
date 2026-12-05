// A new fragment or thread note, opened and ready to type in. The note is made first (app/newItemFile.ts); for a reply the target is written into its properties; then it
// is opened with the cursor at the end. Moved out of main.ts unchanged in behaviour; every dependency is injected, so it is tested without Obsidian
// (tests/app/openNewNote.test.ts). A reply whose target cannot be written still opens: the note exists, and the notice says how to mark it a reply by hand.
import type { StubTarget } from "../studio/stub";
import { stubLabel } from "../studio/stub";
import type { ItemKind } from "./itemTemplate";
import { TM } from "./threadMessages";

export interface OpenNewNoteDeps<F> {
  /** A new note of this kind with this body, or null (a notice says why). */
  makeFile: (kind: ItemKind, body: string) => Promise<F | null>;
  /** Write the reply target into the note's properties; rejects when it cannot. */
  writeTarget: (file: F, target: StubTarget) => Promise<void>;
  /** Open the note in the current tab, cursor at the end of the text, keyboard up. */
  open: (file: F) => Promise<void>;
  warn: (line: string) => void;
  notify: (text: string, ms: number) => void;
}

export async function createNote<F>(deps: OpenNewNoteDeps<F>, kind: ItemKind, body = "", reply?: StubTarget): Promise<void> {
  const file = await deps.makeFile(kind, body);
  if (!file) return;
  if (reply) {
    try {
      await deps.writeTarget(file, reply);
    } catch (err) {
      deps.warn(`writing blyg_stub_of failed: ${err instanceof Error ? err.message : String(err)}`);
      deps.notify(TM.replyNotWritten, 10000);
    }
  }
  await deps.open(file);
  deps.notify(reply ? (body === "" ? TM.replyStartedNoQuote(stubLabel(reply)) : TM.replyStarted(stubLabel(reply))) : kind === "thread" ? TM.created : TM.createdNote, reply ? 10000 : 6000);
}
