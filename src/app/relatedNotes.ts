// #250: "Related notes" for a post you are reading: which of your own notes talk about the same things. Local only: the post's own words are the query, the notes in the folders YOU listed
// are the documents, and the ranking runs on this device (BM25, core/terms.ts). Nothing leaves the device and nothing is written. The boundary is the list: a note outside the listed
// folders is never read, indexed or named, and with no folder listed nothing is searched (fail closed, like "Send passage to note"). Every dependency is injected (tests/app/relatedNotes.test.ts).
import { Bm25Index } from "../core/terms";
import { ownWords } from "../digest/quotes";
import type { ReadingPost } from "../studio/reading";
import { inFolders, parseFolders } from "./passageScope";

export interface RelatedHit {
  path: string;
  name: string;
  /** The folder it is in, so two notes of one name can be told apart. */
  folder: string;
  /** The words of the post found in the note (at most six), so the person sees why it matched. */
  because: string[];
}

export type Related = { ok: true; hits: RelatedHit[] } | { ok: false; message: string };

export interface RelatedNotesHost {
  /** Null: the host cannot look (no vault). */
  relatedNotes(): { find(post: ReadingPost): Promise<Related>; open(hit: RelatedHit): Promise<void> } | null;
}

export interface VaultNotes {
  /** Every Markdown note of the vault (path and name); the folders are checked here, before any text is read. */
  notes(): Array<{ path: string; name: string }>;
  read(path: string): Promise<string>;
  open(path: string): Promise<void>;
}

/** Notes read at most (the newest are not preferred: the first this many in the listed folders), and at most this much text of each: a phone must not stall on a big vault. */
export const MAX_NOTES = 1500;
export const MAX_CHARS = 20_000;
export const MAX_HITS = 8;

const folderOf = (path: string): string => path.split("/").slice(0, -1).join("/");

export function createRelatedNotes(deps: { folders: () => string; vault: () => VaultNotes }): RelatedNotesHost {
  return {
    relatedNotes: () => ({
      find: async (post) => {
        const folders = parseFolders(deps.folders());
        if (folders.length === 0) return { ok: false, message: "Choose the folders to look in first: Settings, Blyg, Related notes. Nothing else of your vault is read." };
        const query = ownWords(post);
        if (query.trim() === "") return { ok: true, hits: [] };
        const vault = deps.vault();
        const inside = vault.notes().filter((n) => inFolders(n.path, folders)).slice(0, MAX_NOTES);
        const docs: Array<{ id: string; text: string }> = [];
        for (const n of inside) {
          try {
            docs.push({ id: n.path, text: `${n.name}\n${(await vault.read(n.path)).slice(0, MAX_CHARS)}` });
          } catch {
            // an unreadable note is left out
          }
        }
        const index = new Bm25Index(docs);
        const names = new Map(inside.map((n) => [n.path, n.name]));
        const hits = index.search(query, { limit: MAX_HITS }).map((h): RelatedHit => ({ path: h.id, name: names.get(h.id) ?? h.id, folder: folderOf(h.id), because: h.terms.slice(0, 6) }));
        return { ok: true, hits };
      },
      open: (hit) => deps.vault().open(hit.path),
    }),
  };
}
