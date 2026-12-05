// The two commands that start or mark a reply from the editor side: "Reply to an item" (a new thread that answers an item picked in the Studio) and "Make this thread a
// reply" (the open, unpublished thread names the item it answers; its text is not touched). Moved out of main.ts unchanged in behaviour; every dependency is injected,
// so each path is tested without Obsidian (tests/app/replyCommands.test.ts).
import type { StubTarget } from "../studio/stub";
import { stubLabel } from "../studio/stub";
import type { StudioPick } from "../studio/picker";
import { replyBody } from "./threadCommands";
import { TM } from "./threadMessages";

/** A file of the vault as these commands need it (Obsidian's `TFile` in the plugin). */
export interface ReplyFile { path: string; extension: string }

export interface ReplyCommandDeps<F extends ReplyFile> {
  /** A Studio is set up (an address that parses). */
  hasStudio: () => boolean;
  /** At least one route publishes to a Studio. */
  hasStudioRoute: () => boolean;
  /** The file lies in a Studio folder. */
  inStudioRoute: (file: F) => boolean;
  activeFile: () => F | null;
  /** The note's `blyg_kind`. */
  kindOf: (file: F) => unknown;
  /** The note carries a published version of this Studio's record (a published thread cannot become a reply). */
  isPublished: (file: F) => boolean;
  /** The picker window (searching the Studio and the vault); null when closed. */
  choose: (file: F | null) => Promise<StudioPick | null>;
  target: (pick: StudioPick) => Promise<{ ok: true; target: StubTarget } | { ok: false; message: string }>;
  /** The id form of the whole item, as a note embeds it. */
  wholeRef: (pick: StudioPick) => string;
  /** A new thread note with this body and its reply target written. */
  createThread: (body: string, target: StubTarget) => Promise<void>;
  /** Write the reply target into the note's properties; rejects when it cannot. */
  writeTarget: (file: F, target: StubTarget) => Promise<void>;
  notify: (text: string, ms: number) => void;
  warn: (line: string) => void;
  refreshPanels: () => void;
}

/** "Reply to an item": pick an item, then a new thread whose first line embeds it (nothing for an item the Studio does not read: the reply is a link alone). */
export async function replyToItem<F extends ReplyFile>(deps: ReplyCommandDeps<F>): Promise<void> {
  if (!deps.hasStudio() || !deps.hasStudioRoute()) return void deps.notify(TM.replyNeedsStudio, 8000);
  const picked = await deps.choose(deps.activeFile());
  if (!picked) return;
  const target = await deps.target(picked);
  if (!target.ok) return void deps.notify(target.message, 10000);
  await deps.createThread(picked.quotable === false ? "" : replyBody(deps.wholeRef(picked)), target.target);
}

/** "Make this thread a reply": only for a thread in a Studio folder that is not published yet. */
export async function makeActiveThreadAReply<F extends ReplyFile>(deps: ReplyCommandDeps<F>): Promise<void> {
  const file = deps.activeFile();
  if (!file || file.extension !== "md" || !deps.hasStudio() || !deps.inStudioRoute(file)) return void deps.notify(TM.replyNeedsStudio, 8000);
  if (deps.kindOf(file) !== "thread") return void deps.notify(TM.replyNeedsThread, 8000);
  if (deps.isPublished(file)) return void deps.notify(TM.replyPublished, 10000);
  const picked = await deps.choose(file);
  if (!picked) return;
  const target = await deps.target(picked);
  if (!target.ok) return void deps.notify(target.message, 10000);
  try {
    await deps.writeTarget(file, target.target);
    deps.notify(TM.replyMarked(stubLabel(target.target)), 10000);
  } catch (err) {
    deps.warn(`writing blyg_stub_of failed: ${err instanceof Error ? err.message : String(err)}`);
    deps.notify(TM.replyWriteFailed, 8000);
  }
  deps.refreshPanels();
}
