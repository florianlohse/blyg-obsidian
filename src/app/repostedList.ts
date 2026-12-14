// "List reposted items": which old item became which new one (the Studio notes' `blyg_previous`), in a window to copy, for the site's redirect rules (roadmap S3.1).
// Moved out of main.ts unchanged in behaviour; the vault, the window and the notices are injected (tests/app/repostedList.test.ts).
import type { StudioAddress } from "../studio/address";
import { repeatedOldIds, repostMap, repostMapText } from "../studio/repostMap";
import { TM } from "./threadMessages";

export interface RepostedListDeps {
  address: () => StudioAddress | null;
  /** The old blyg's origin (the origin the reposted items were published at). */
  oldOrigin: () => string;
  /** Every note in a Studio folder, with its name and properties. */
  studioNotes: () => Array<{ name: string; frontmatter: Record<string, unknown> }>;
  /** A window with a title, an explanation and the text to copy; `done` says whether copying worked. */
  showText: (title: string, intro: string, text: string, done: (copied: boolean) => void) => void;
  notify: (text: string, ms: number) => void;
}

export function listRepostedItems(deps: RepostedListDeps): void {
  const address = deps.address();
  if (!address) return void deps.notify(TM.noStudioSetUp, 8000);
  const lines = repostMap(deps.studioNotes(), address, deps.oldOrigin());
  if (lines.length === 0) return void deps.notify(TM.noRepostedNotes, 10000);
  const repeated = repeatedOldIds(lines).length;
  const noOld = lines.filter((l) => l.oldPage === null).length;
  deps.showText(
    "Reposted items",
    `${lines.length} note${lines.length === 1 ? "" : "s"} in Studio folders ${lines.length === 1 ? "was" : "were"} reposted${noOld > 0 ? `; ${noOld} without an old address (shown as -)` : ""}.${repeated > 0 ? ` Careful: ${repeated} old id${repeated === 1 ? " is" : "s are"} listed more than once (a note reposted twice), so the map is ambiguous there; the lines are marked REPEATED.` : ""} Copy the text and send it where the redirect rules are written.`,
    repostMapText(lines, address.origin),
    (ok) => deps.notify(ok ? "Copied." : "Could not copy: the text is selected, copy it by hand.", 5000),
  );
}
