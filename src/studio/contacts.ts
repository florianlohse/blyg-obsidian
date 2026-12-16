// The Studio's address book (#275, Studio 0.55 and later; contract 6 and 7): a contact is a petname `@handle` for a person's blyg. Typing `@handle` in an item makes a link at publish
// when the handle names a contact. Pure: reading the wire shape, the handle grammar the Studio enforces (checked against a local Studio 0.80.0: letters, digits, "-" and "_", starting with a
// letter or digit, at most 39 characters), and the ranking of suggestions. Nothing here asks the Studio.
export interface StudioContact {
  id: string;
  handle: string;
  name: string;
  url: string;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function readContact(row: unknown): StudioContact | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const id = str(r.id);
  const handle = str(r.handle);
  if (id === null || id === "" || handle === null || handle === "") return null;
  return { id, handle, name: str(r.name) ?? "", url: str(r.url) ?? "" };
}

export const HANDLE_MAX = 39;
const HANDLE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why a handle would be refused (the Studio's own rule, said before anything is sent), or null. The leading "@" is not part of the handle. */
export function handleProblem(handle: string): string | null {
  if (handle === "") return "Type a handle.";
  if (handle.length > HANDLE_MAX) return `A handle has at most ${HANDLE_MAX} characters.`;
  if (!HANDLE.test(handle)) return "A handle is letters, digits, - and _, starting with a letter or digit.";
  return null;
}

/** A first guess for a handle from a name or a host: lower case, words joined by "-", only the allowed characters, at most HANDLE_MAX. "" when nothing usable is left. */
export function guessHandle(source: string): string {
  const base = source
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, HANDLE_MAX).replace(/-+$/g, "");
}

/** Contacts to offer for what was typed after the "@": handles that start with it first, then handles or names that contain it; at most `limit`. Case ignored. */
export function suggestContacts(book: readonly StudioContact[], typed: string, limit = 8): StudioContact[] {
  const q = typed.toLowerCase();
  const starts: StudioContact[] = [];
  const has: StudioContact[] = [];
  for (const c of [...book].sort((a, b) => a.handle.localeCompare(b.handle))) {
    if (c.handle.toLowerCase().startsWith(q)) starts.push(c);
    else if (c.handle.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) has.push(c);
  }
  return [...starts, ...has].slice(0, limit);
}

/** Is this handle already in the book (case ignored, as the Studio does)? */
export const handleTaken = (book: readonly StudioContact[], handle: string): boolean => book.some((c) => c.handle.toLowerCase() === handle.toLowerCase());
