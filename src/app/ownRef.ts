// What stands between `![[` and `]]` (or `[[` and `]]`) for a WHOLE item the Studio picker chose: an own item with exactly one published note in the vault
// is written by that note's name (plain Obsidian; translated to its id at publish), anything else as the picker writes it (src/studio/picker.ts).
import type { NoteEditPort, VaultPort } from "../platform/ports";
import type { Route } from "../settings/schema";
import { ownNoteName } from "../studio/text";
import { wholeRef, type StudioPick } from "../studio/picker";

export interface OwnRefDeps {
  vault: VaultPort;
  edit: NoteEditPort;
  routes: Route[];
  /** The Studio's origin; null when none is set up (every item then keeps its picker form). */
  origin: string | null;
  fragmentCharCap: number;
  /** What Obsidian links a vault note by, seen from `from`. */
  linkText: (path: string, from: string) => string;
}

export function wholeRefOf(pick: StudioPick, from: string, d: OwnRefDeps): string {
  const ctx = { vault: d.vault, routes: d.routes, fromPath: from, origin: d.origin ?? "", fragmentCharCap: d.fragmentCharCap };
  return wholeRef(pick, pick.path ? d.linkText(pick.path, from) : "", (id) => (d.origin === null ? null : ownNoteName(id, ctx, d.edit)));
}
