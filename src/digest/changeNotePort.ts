// A one-slot bridge so the open post can show a revised post's change note from the Daily's own note cache (digest/changeNotes.ts: asked once per item and version, kept on this device),
// instead of asking the Studio a second time: src/digest/register.ts sets the source, the reader asks. With no source (the Daily is off) the reader asks the Studio itself.
import type { ReadingPost } from "../studio/reading";

export type ChangeNoteSource = (post: ReadingPost) => Promise<string>;
let source: ChangeNoteSource | null = null;
export const setChangeNoteSource = (s: ChangeNoteSource | null): void => {
  source = s;
};
export const changeNoteSource = (): ChangeNoteSource | null => source;
