// #268: "Restore an earlier version of this item": bring the text of one earlier published version of your own item back into its note, after a preview of what changes.
// The note is the author's workspace, so this only replaces the note's text (never its properties) and sends nothing: publishing stays a separate act, through the usual preview.
// The text the preview showed is checked again just before the replacement (`replaceBody` refuses when the note changed meanwhile), so an edit made while the window was open is
// never overwritten. Every dependency is injected (tests/app/restoreVersion.test.ts).
import { diffText, type TextDiff } from "../core/diff";
import { normalizeContentMd } from "../core/normalize";

export interface VersionChoice {
  version: number;
  publishedAt: string;
  note: string | null;
  contentMd: string;
  withdrawn: boolean;
}

export interface RestorePreview {
  version: number;
  before: string;
  after: string;
  diff: TextDiff;
}

export interface RestoreDeps {
  /** The published versions of the item, newest first; null with a sentence when they cannot be read. */
  versions(): Promise<{ ok: true; versions: VersionChoice[]; complete: boolean } | { ok: false; message: string }>;
  /** The note's text now (the properties left out). */
  body(): Promise<string>;
  /** The window that lists the versions: the one chosen, or null. */
  pick(versions: VersionChoice[], current: string): Promise<VersionChoice | null>;
  /** The window that shows what changes: true to go on. */
  confirm(preview: RestorePreview): Promise<boolean>;
  /** Replace the note's text, given the text the preview was made from; rejects when the note differs by then. */
  replace(expected: string, replacement: string): Promise<void>;
  notify(text: string, ms: number): void;
}

/** The versions that can be restored: a withdrawn "version" is the end cap, not a text. */
export const restorable = (versions: readonly VersionChoice[]): VersionChoice[] => versions.filter((v) => !v.withdrawn && v.contentMd.trim() !== "");

/** Both texts above this size are compared as one block each (a phone must not stall). */
const MAX_DIFF = 60_000;

export function previewOf(version: VersionChoice, body: string): RestorePreview {
  const before = normalizeContentMd(body);
  const after = normalizeContentMd(version.contentMd);
  const diff = before.length + after.length > MAX_DIFF ? { blocks: [{ kind: "change" as const, ops: [{ type: "del" as const, text: before }, { type: "add" as const, text: after }] }], addedWords: 0, removedWords: 0, identical: before === after } : diffText(before, after);
  return { version: version.version, before, after, diff };
}

export async function restoreVersion(deps: RestoreDeps): Promise<"restored" | "cancelled" | "nothing" | "failed"> {
  const got = await deps.versions();
  if (!got.ok) return void deps.notify(got.message, 8000), "failed";
  const choices = restorable(got.versions);
  if (choices.length === 0) return void deps.notify("This item has no published earlier version to restore.", 8000), "nothing";
  const current = await deps.body();
  const chosen = await deps.pick(choices, current);
  if (chosen === null) return "cancelled";
  // The note may have changed while the list was open: the preview is made from the text as it is now.
  const body = await deps.body();
  const preview = previewOf(chosen, body);
  if (preview.diff.identical) return void deps.notify(`The note already says what version ${chosen.version} says.`, 6000), "nothing";
  if (!(await deps.confirm(preview))) return "cancelled";
  const lead = /^(\r?\n)*/.exec(body)?.[0] ?? "";
  try {
    await deps.replace(body, `${lead}${preview.after}${preview.after.endsWith("\n") ? "" : "\n"}`);
  } catch {
    deps.notify("The note changed while you were looking. Nothing was replaced: open the window again.", 10000);
    return "failed";
  }
  deps.notify(`The note now says version ${chosen.version}. Nothing was sent: publish when you want it online. The earlier text is not kept here unless you undo (Ctrl/Cmd+Z) or your vault has history.`, 12000);
  return "restored";
}
