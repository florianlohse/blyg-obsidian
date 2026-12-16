// #271: a revised post says what changed. One quiet line above the body, "Changed in version 3: <the author's note>", with "All versions" opening the full history
// (ui/PostVersionsModal.ts) on a tap. Only the newest note is shown; the history is never drawn unasked. A post with one version, your own post, or a failed
// lookup gets no line. Text only. The words are in `changeLine` (tested); `drawChangeNote` only draws.
import { changeNoteSource } from "../digest/changeNotePort";
import { hasVersions, type PostVersions, type VersionRow } from "../app/postVersions";
import type { ReadingPost } from "../studio/reading";

const MAX_NOTE = 240;

/** The line's words for version `version` and its note, or null when that is not a revision. */
export function changeLineOf(version: number, rawNote: string | null): string | null {
  if (version < 2) return null;
  const note = (rawNote ?? "").replace(/\s+/g, " ").trim();
  if (note === "") return `Revised in version ${version}`;
  return `Changed in version ${version}: ${note.length > MAX_NOTE ? `${note.slice(0, MAX_NOTE - 1).trimEnd()}…` : note}`;
}

/** The same from the version rows of the Studio's history (the current one). */
export function changeLine(rows: VersionRow[]): string | null {
  const current = rows.find((r) => r.current) ?? rows[0];
  return current ? changeLineOf(current.version, current.note) : null;
}

export function drawChangeNote(into: HTMLElement, p: ReadingPost, api: PostVersions | null, openHistory: () => void, fetched = true): void {
  if (api === null || !fetched || !hasVersions(p)) return;
  const line = into.createDiv({ cls: "blyg-reader-changenote blyg-reader-quiet" });
  line.hide();
  const cached = changeNoteSource();
  // The Daily's note cache answers when the Daily is on (one ask per item and version, shared with the Daily); otherwise the Studio's history is read here.
  const asked: Promise<{ ok: true; text: string | null } | { ok: false }> = cached
    ? cached(p).then((note) => ({ ok: true as const, text: changeLineOf(p.version, note) }))
    : api.history(p).then((got) => (got.ok ? { ok: true as const, text: changeLine(got.value) } : { ok: false as const }));
  void asked.then((got) => {
    if (!line.isConnected || !got.ok) return line.remove();
    const text = got.text;
    if (text === null) return line.remove();
    line.createSpan({ text: `${text} · ` });
    const all = line.createEl("button", { cls: "blyg-linkbtn", text: "All versions", attr: { title: "See every version of this post and what each changed" } });
    all.addEventListener("click", openHistory);
    line.show();
  }, () => line.remove());
}
