// When does a quote directive show as written instead of as its preview (Live Preview)? Only while the person is really in the line (#418). Obsidian opens a note with the
// cursor on its first line of text, which in a reply note is the quote line itself: a cursor that was only PLACED there (opening a note, a restored layout, a script) must not
// make the preview step aside, because then Obsidian's own "… is not created yet" box is all that is left on the line. A move the person made (a tap, an arrow key, typing, the
// card's "Edit line") engages the line; leaving it ends that. Pure: the editor extension reads the facts from the transaction.

/** What one editor transaction says about the cursor and the directives. */
export interface EngageFacts {
  /** The selection touches the line of at least one directive after this transaction. */
  touching: boolean;
  /** The transaction came from the person (a select, move, input or delete event), not from code. */
  byPerson: boolean;
}

/**
 * The new "engaged" state. A move the person made decides it: engaged when it landed in a directive's line, not engaged when it landed elsewhere. A move made by code (Obsidian
 * placing the cursor, a restored layout, the phone's own selection sync after a focus) never engages and never ends an engagement: the state stays as it was.
 */
export const engagedAfter = (was: boolean, f: EngageFacts): boolean => (f.byPerson ? f.touching : was);

/** The user events that count as the person's own move (CodeMirror's names; `select.pointer` and `input.type` match their prefix). */
export const PERSON_EVENTS: readonly string[] = ["select", "input", "delete", "move"];
