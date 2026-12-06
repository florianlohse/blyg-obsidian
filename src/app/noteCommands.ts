// Three commands that change or make a note's own structure: "Make thread" (a fragment note becomes a thread), "New fragment/thread" from a selection (the selected text
// moves into a new item and is embedded in its place), and "Choose hoppers" (the Studio's hoppers for the open note). Moved out of main.ts unchanged in behaviour; every
// dependency is injected, so each path is tested without Obsidian (tests/app/noteCommands.test.ts).
import type { StudioHopper } from "../studio/types";
import { readHopperNames } from "../studio/hoppers";
import { BREAKS_KEY } from "../studio/text";
import type { Outcome } from "../publish/types";
import { M } from "../publish/messages";
import { embedReplacement, extractedItemBody, extractionVerdict, renamedForThread, threadConversion } from "./threadCommands";
import type { ItemKind } from "./itemTemplate";
import { TM } from "./threadMessages";

/** Which route a path lies in: a Blyg folder (GitHub), a Studio folder, a plain one, or none. */
export type RouteMode = "blyg" | "plain" | "studio" | null;

// ---- Make thread --------------------------------------------------------------------------------------------------------------------------------------------

export interface MakeThreadFile { extension: string; basename: string; /** The folder as a prefix with its trailing slash; "" at the vault's root. */ folder: string }

export interface MakeThreadDeps<F extends MakeThreadFile> {
  activeFile: () => F | null;
  routeMode: (file: F) => RouteMode;
  /** The note's `blyg_id` and `blyg_kind` as written. */
  id: (file: F) => unknown;
  kind: (file: F) => unknown;
  setThread: (file: F) => Promise<void>;
  /** Something already has this path. */
  exists: (path: string) => boolean;
  /** Rename keeping the links and embeds elsewhere in the vault; rejects when it cannot. */
  rename: (file: F, path: string) => Promise<void>;
  refreshPanels: () => void;
  notify: (text: string, ms: number) => void;
}

/** The open note becomes a thread. An automatic "Fragment …" name becomes "Thread …"; if only the rename fails the note is still a thread. */
export async function makeThread<F extends MakeThreadFile>(deps: MakeThreadDeps<F>): Promise<void> {
  const file = deps.activeFile();
  if (!file) return void deps.notify(TM.openNoteFirst, 4000);
  const verdict = threadConversion({ inBlygRoute: file.extension === "md" && (deps.routeMode(file) === "blyg" || deps.routeMode(file) === "studio"), id: deps.id(file), kind: deps.kind(file) });
  if (!verdict.ok) return void deps.notify(verdict.message, 8000);
  await deps.setThread(file);
  const renamed = renamedForThread(file.basename, (n) => deps.exists(`${file.folder}${n}.${file.extension}`));
  if (renamed !== null) {
    try {
      await deps.rename(file, `${file.folder}${renamed}.${file.extension}`);
    } catch {
      // the note is a thread either way; only the name stays as it was
    }
  }
  deps.refreshPanels();
  deps.notify(TM.nowThread, 6000);
}

// ---- A new item from the selection --------------------------------------------------------------------------------------------------------------------------

export interface ExtractEditor {
  getSelection: () => string;
  getCursor: (which: "from" | "to") => { line: number; ch: number };
  getLine: (line: number) => string;
  replaceSelection: (text: string) => void;
}

export interface NewItemDeps {
  /** The editor view the user was in, or null. */
  view: () => { path: string; editor: ExtractEditor } | null;
  /** A new, empty item of this kind (no selection to move). */
  createEmpty: (kind: ItemKind) => Promise<void>;
  routeMode: (path: string) => RouteMode;
  /** The note's declared kind, or "fragment" when it declares none. */
  declaredKind: (path: string) => "fragment" | "thread";
  hasId: (path: string) => boolean;
  /** A new note of this kind with this body, or null (a notice says why). */
  makeFile: (kind: ItemKind, body: string) => Promise<{ basename: string; path: string } | null>;
  /** The link text of the new note as seen from the note being edited. */
  linkText: (file: { path: string }, from: string) => string;
  fragmentCharCap: () => number;
  notify: (text: string, ms: number) => void;
}

/** "New fragment" / "New thread": with text selected in a note, that text moves into the new item and is embedded where it was. */
export async function newItem(deps: NewItemDeps, kind: ItemKind): Promise<void> {
  const view = deps.view();
  const selection = view?.editor.getSelection() ?? "";
  if (!view || selection.trim() === "") return deps.createEmpty(kind);
  const verdict = extractionVerdict({ routeMode: deps.routeMode(view.path), kind: deps.declaredKind(view.path), hasId: deps.hasId(view.path) });
  if (!verdict.ok) return void deps.notify(verdict.reason === "plain-route" ? TM.extractPlain : verdict.reason === "fragment" ? TM.extractFragment : TM.extractPublishedFragment, 10000);
  const editor = view.editor;
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  const created = await deps.makeFile(kind, extractedItemBody(selection));
  if (!created) return;
  editor.replaceSelection(embedReplacement({ before: editor.getLine(from.line).slice(0, from.ch), after: editor.getLine(to.line).slice(to.ch) }, deps.linkText(created, view.path)));
  const cap = deps.fragmentCharCap();
  const notices = [TM.extractDone(created.basename, selection.trim().length)];
  if (kind === "fragment" && selection.trim().length > cap) notices.push(TM.extractTooLong(selection.trim().length, cap));
  const fromMode = deps.routeMode(view.path);
  if (fromMode === "blyg" || fromMode === "studio") notices.push(TM.extractPublishFirst);
  deps.notify(notices.join(" "), 14000);
}

// ---- Hoppers ------------------------------------------------------------------------------------------------------------------------------------------------

export interface HoppersDeps<F extends { extension: string }> {
  activeFile: () => F | null;
  inStudioRoute: (file: F) => boolean;
  list: () => Promise<{ ok: true; hoppers: StudioHopper[] } | { ok: false; outcome: Outcome }>;
  /** The note's `blyg_hoppers` as written. */
  current: (file: F) => unknown;
  choose: (hoppers: StudioHopper[], current: string[], unknown: string[]) => Promise<string[] | null>;
  write: (file: F, names: string[]) => Promise<void>;
  show: (outcome: Outcome) => void;
  warn: (line: string) => void;
  refreshPanels: () => void;
  notify: (text: string, ms: number) => void;
}

/** Choose which of the Studio's hoppers the open note goes into. Names the Studio does not know are kept and offered as such. */
export async function chooseHoppersForNote<F extends { extension: string }>(deps: HoppersDeps<F>): Promise<void> {
  const file = deps.activeFile();
  if (!file || file.extension !== "md" || !deps.inStudioRoute(file)) return void deps.notify("Open a note in a Studio folder first.", 6000);
  const listed = await deps.list();
  if (!listed.ok) return deps.show(listed.outcome);
  const read = readHopperNames(deps.current(file));
  const current = read.ok ? read.names : [];
  const known = (n: string): boolean => listed.hoppers.some((h) => h.name.toLowerCase() === n.toLowerCase() || (h.slug !== null && h.slug.toLowerCase() === n.toLowerCase()));
  const names = await deps.choose(listed.hoppers, current, current.filter((n) => !known(n)));
  if (names === null) return;
  try {
    await deps.write(file, names);
    deps.notify(M.hoppersPicked(names), 8000);
  } catch (err) {
    deps.warn(`writing blyg_hoppers failed: ${err instanceof Error ? err.message : String(err)}`);
    deps.notify("The note's hoppers could not be written. Try again.", 8000);
  }
  deps.refreshPanels();
}

/** #292: switch the note between keeping single line breaks (no property) and joining them into paragraphs (`blyg_breaks: join`). The note's text is not touched; the next publish sends the other text, and the panel then says there are changes not sent yet. */
export async function toggleLineBreaks<F>(deps: { file: () => F | null; update: (file: F, fn: (fm: Record<string, unknown>) => void) => Promise<void>; notify: (text: string) => void }): Promise<void> {
  const file = deps.file();
  if (!file) return deps.notify(TM.openANote);
  let joined = false;
  await deps.update(file, (fm) => {
    joined = fm[BREAKS_KEY] !== "join";
    if (joined) fm[BREAKS_KEY] = "join";
    else delete fm[BREAKS_KEY];
  });
  deps.notify(joined ? "Line breaks in this note will be joined into paragraphs. Publish the update to send it." : "Line breaks in this note will be kept. Publish the update to send it.");
}
