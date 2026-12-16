// The Studio's address book as the plugin uses it (#275): the list of contacts for `@` suggestions (read, kept for the session, `owner:read`), and "Add author to address book" from the
// reader (`POST /contacts`, then a best-effort `POST /contacts/{id}/resolve`, `owner:manage`). Nothing is written until the person confirms a handle. Every dependency is injected
// (tests/app/contactBook.test.ts).
import type { StudioContact } from "../studio/contacts";
import { handleProblem, handleTaken } from "../studio/contacts";
import type { ReadingPost } from "../studio/reading";
import type { ReaderStudio } from "./readerService";

export type Got<T> = { ok: true; value: T } | { ok: false; message: string };

export interface ContactBook {
  /** The contacts (kept for a while, `fresh` reads again). Value null: this Studio has no address book. */
  list(fresh?: boolean): Promise<Got<StudioContact[] | null>>;
  /** What is held now, without asking (for the editor's suggestions while typing). */
  held(): StudioContact[];
  /** Add a person. `resolved` says whether the Studio could read their blyg and bind its identifiers (it is added either way). */
  add(input: { handle: string; name: string; url: string }): Promise<Got<{ contact: StudioContact; resolved: boolean }>>;
}

export interface ContactHost {
  /** Null: no Studio to ask. */
  contactBook(): ContactBook | null;
}

const FORBIDDEN = "Your token cannot manage the address book. It needs the permission “owner:manage”: make a new token with every permission.";
const KEEP_MS = 5 * 60 * 1000;

/** Where the person's blyg is, for a contact: the post's blyg address, else the author's own page. */
export const contactUrlOf = (p: Pick<ReadingPost, "origin" | "authorUrl">): string | null => p.authorUrl ?? p.origin ?? null;

/** Can this post's author be added: it is someone else's post, from a blyg with an address. */
export const contactable = (p: Pick<ReadingPost, "subscriptionId" | "own" | "origin" | "authorUrl">): boolean => p.subscriptionId !== "" && p.own !== true && contactUrlOf(p) !== null;

export function createContactBook(deps: { build: () => ReaderStudio; now: () => number }): ContactHost {
  // One slot per Studio address, kept in this closure for the session.
  const kept = new Map<string, { at: number; list: StudioContact[] }>();
  let last: StudioContact[] = [];
  return {
    contactBook: () => {
      const built = deps.build();
      if (!built.ok) return null;
      const { client, address } = built.studio;
      const say = (r: { kind: string; message?: string }): string => (r.kind === "forbidden" ? FORBIDDEN : r.kind === "unauthorized" ? "The Studio did not accept the token." : (r.message ?? "The Studio did not answer."));
      return {
        held: () => kept.get(address.origin)?.list ?? last,
        list: async (fresh = false) => {
          const hit = kept.get(address.origin);
          if (!fresh && hit && deps.now() - hit.at < KEEP_MS) return { ok: true, value: hit.list };
          try {
            const got = await client.contacts();
            if (got.kind !== "ok") return { ok: false, message: say(got) };
            if (got.value === null) return { ok: true, value: null };
            kept.set(address.origin, { at: deps.now(), list: got.value });
            last = got.value;
            return { ok: true, value: got.value };
          } catch {
            return { ok: false, message: "The Studio could not be reached." };
          }
        },
        add: async (input) => {
          const handle = input.handle.replace(/^@/, "").trim();
          const problem = handleProblem(handle);
          if (problem !== null) return { ok: false, message: problem };
          if (input.name.trim() === "" || input.url.trim() === "") return { ok: false, message: "The contact needs a name and an address." };
          try {
            const book = kept.get(address.origin)?.list ?? [];
            if (handleTaken(book, handle)) return { ok: false, message: `@${handle} is already in your address book.` };
            const made = await client.createContact({ handle, name: input.name.trim(), url: input.url.trim() });
            if (made.kind !== "ok") return { ok: false, message: made.kind === "rejected" || made.kind === "conflict" ? (made.kind === "rejected" ? made.message : "The Studio refused it.") : say(made) };
            kept.set(address.origin, { at: deps.now(), list: [...book, made.value] });
            last = [...book, made.value];
            let resolved = false;
            try {
              resolved = (await client.resolveContact(made.value.id)).kind === "ok";
            } catch {
              resolved = false;
            }
            return { ok: true, value: { contact: made.value, resolved } };
          } catch {
            return { ok: false, message: "The Studio could not be reached." };
          }
        },
      };
    },
  };
}
