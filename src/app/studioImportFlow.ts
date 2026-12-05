// "Import from the Studio": scan for items that have no note, let the owner choose (and hide) some, then create the notes. Moved out of main.ts unchanged in behaviour;
// every dependency is injected (the Studio scan, the window, the note maker, the stored ignore list, the write lock), so each path is tested without Obsidian
// (tests/app/studioImportFlow.test.ts). Nothing is written to the vault unless something was chosen; the ignore list is saved before the notes are made.
import { M } from "../publish/messages";
import type { Outcome } from "../publish/types";
import type { ImportDeps, ScanResult } from "../publish/studioImport";
import type { ImportChoice, ImportListInfo } from "../ui/ImportModal";
import type { Route } from "../settings/schema";
import type { ImportCandidate } from "../studio/import";

export interface StudioImportDeps {
  /** A publish or withdraw (or this import) is running. */
  busy: () => boolean;
  setBusy: (busy: boolean) => void;
  build: () => { ok: true; deps: ImportDeps } | { ok: false; outcome: Outcome };
  /** The ids the owner asked not to be offered again. */
  ignored: () => Promise<Set<string>>;
  scan: (deps: ImportDeps, ignored: ReadonlySet<string>) => Promise<ScanResult>;
  /** Every Studio folder, for the window's own choice. */
  folders: () => Array<{ value: string; label: string }>;
  choose: (info: ImportListInfo) => Promise<ImportChoice | "show-hidden" | null>;
  /** Add and remove ids on the ignore list; rejects when it cannot be saved. */
  saveIgnored: (change: { add: string[]; remove: string[] }) => Promise<void>;
  /** The route of the folder chosen in the window. */
  routeOf: (folder: string) => { ok: true; route: Route } | { ok: false; message: string };
  create: (deps: ImportDeps, chosen: ImportCandidate[], route: Route) => Promise<Outcome>;
  notify: (text: string, ms: number) => void;
  warn: (line: string) => void;
  show: (outcome: Outcome) => void;
  refreshPanels: () => void;
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

export async function importFromStudio(deps: StudioImportDeps, showHidden = false): Promise<void> {
  if (deps.busy()) return void deps.notify("Another publish or withdraw is still in progress. Finish or cancel it first.", 6000);
  const built = deps.build();
  if (!built.ok) return deps.show(built.outcome);
  const ignored = await deps.ignored();
  const scan = await deps.scan(built.deps, showHidden ? new Set() : ignored);
  if (!scan.ok) return deps.show(scan.outcome);
  const { candidates, skipped } = scan.scan;
  const notes = [
    ...(skipped.withdrawn > 0 ? [`${skipped.withdrawn} withdrawn item${plural(skipped.withdrawn, " is", "s are")} not offered.`] : []),
    ...(skipped.unreadable > 0 ? [`${skipped.unreadable} item${plural(skipped.unreadable, "", "s")} could not be read and ${plural(skipped.unreadable, "is", "are")} not offered.`] : []),
    ...(scan.complete ? [] : [M.studioImportIncomplete]),
  ];
  if (candidates.length === 0 && (skipped.ignored === 0 || showHidden)) return void deps.notify([M.studioImportNone, ...notes].join(" "), 8000);
  const answer = await deps.choose({ folder: scan.route.vaultPrefix, folders: deps.folders(), candidates, notes, hidden: skipped.ignored, hiddenShown: showHidden });
  if (answer === "show-hidden") return importFromStudio(deps, true);
  if (answer === null) return void deps.notify(M.studioImportCancelled, 6000);
  try {
    await deps.saveIgnored({ add: answer.ignore, remove: answer.chosen });
  } catch (err) {
    deps.warn(`saving the import's ignore list failed (ignored): ${err instanceof Error ? err.message : String(err)}`);
  }
  if (answer.chosen.length === 0) {
    return void deps.notify(answer.ignore.length > 0 ? `Nothing imported. ${answer.ignore.length} item${plural(answer.ignore.length, " is", "s are")} not offered again.` : M.studioImportCancelled, 6000);
  }
  if (deps.busy()) return;
  deps.setBusy(true);
  try {
    const chosen = new Set(answer.chosen);
    const target = deps.routeOf(answer.folder);
    deps.show(target.ok ? await deps.create(built.deps, candidates.filter((c) => chosen.has(c.id)), target.route) : { status: "refused", notices: [target.message] });
  } finally {
    deps.setBusy(false);
  }
  deps.refreshPanels();
}
