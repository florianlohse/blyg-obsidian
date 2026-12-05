// "Insert quote" and "Insert item link" in a note of a Blyg or Studio folder: the checks on the note, then the route's own flow. A note in a Studio folder goes to the Studio
// flow (app/studioInsert.ts); a note in a Blyg (GitHub) folder picks among the published items of the vault. Moved out of main.ts unchanged in behaviour; every
// dependency is injected, so each path is tested without Obsidian (tests/app/githubInsert.test.ts).
import type { Quotable } from "../publish/items";
import type { Outcome } from "../publish/types";
import { quoteBlock, type PickerCandidate, type QuoteChoice } from "./threadCommands";
import { TM } from "./threadMessages";

export interface InsertNote { path: string; extension: string }

export interface GithubInsertDeps {
  /** The open note, or null. */
  note: () => InsertNote | null;
  routeMode: (path: string) => "blyg" | "plain" | "studio" | null;
  /** The note's declared kind (`blyg_kind`), "thread", "fragment", or undefined when it declares none. */
  kindOf: (path: string) => string | undefined;
  /** The Studio route's own flows. */
  studioQuote: (note: InsertNote) => Promise<void>;
  studioLink: (note: InsertNote) => Promise<void>;
  /** The published items of the vault that can be quoted from this note. */
  candidates: (activePath: string) => Promise<PickerCandidate[]>;
  pickItem: (candidates: PickerCandidate[], placeholder?: string) => Promise<PickerCandidate | null>;
  fetchQuotable: (id: string) => Promise<Quotable>;
  choosePassage: (quotable: Extract<Quotable, { ok: true }>) => Promise<QuoteChoice | "link" | null>;
  /** The link text of a vault note as seen from `from`. */
  linkText: (file: { path: string }, from: string) => string;
  replaceSelection: (text: string) => void;
  putBlock: (block: string, choice: QuoteChoice) => void;
  notify: (text: string, ms: number) => void;
  show: (outcome: Outcome) => void;
}

/** The quote of a published item, whole or a passage, into a thread. */
export async function insertQuote(deps: GithubInsertDeps): Promise<void> {
  const note = deps.note();
  if (!note) return;
  const mode = deps.routeMode(note.path);
  if (note.extension !== "md" || (mode !== "blyg" && mode !== "studio")) return void deps.notify(TM.quotesNeedBlygFolder, 6000);
  if (deps.kindOf(note.path) !== "thread") return void deps.notify(TM.notAThread, 8000);
  if (mode === "studio") return deps.studioQuote(note);
  const candidates = await deps.candidates(note.path);
  if (candidates.length === 0) return void deps.notify(TM.nothingToQuote, 8000);
  const picked = await deps.pickItem(candidates);
  if (!picked) return;
  deps.notify(TM.reading, 3000);
  const quotable = await deps.fetchQuotable(picked.id);
  if (!quotable.ok) return void deps.show(quotable.outcome);
  const choice = await deps.choosePassage(quotable);
  if (!choice) return;
  if (choice === "link") {
    deps.replaceSelection(`[[${deps.linkText(picked, note.path)}]]`);
    deps.notify(TM.linkInserted, 5000);
    return;
  }
  const block = quoteBlock(deps.linkText(picked, note.path), choice);
  if (!block.ok) return void deps.notify(block.reason === "cannot" ? TM.cannotQuote : TM.selectFirst, 8000);
  deps.putBlock(block.text, choice);
}

/** A link to a published item, in a fragment or a thread. */
export async function insertItemLink(deps: GithubInsertDeps): Promise<void> {
  const note = deps.note();
  if (!note) return;
  const mode = deps.routeMode(note.path);
  if (note.extension !== "md" || (mode !== "blyg" && mode !== "studio")) return void deps.notify(TM.linksNeedBlygFolder, 6000);
  if (mode === "studio") return deps.studioLink(note);
  const candidates = await deps.candidates(note.path);
  if (candidates.length === 0) return void deps.notify(TM.nothingToQuote, 8000);
  const picked = await deps.pickItem(candidates, "Choose a published item to link to…");
  if (!picked) return;
  deps.replaceSelection(`[[${deps.linkText(picked, note.path)}]]`);
  deps.notify(TM.linkInserted, 5000);
}
