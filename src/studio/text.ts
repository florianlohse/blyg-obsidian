// What a note's text becomes on its way to a Studio, and what stops it, decided locally before any request (docs/plans/S2-studio-client.md
// §4.5). Pure: the publish service and the panel both call `prepareStudioText`, so the two cannot disagree.
//
// Names in the vault, ids on the wire (as in the GitHub flow): `![[Note name]]` of a note published in THIS Studio becomes `![[<id>]]`, and
// `[[Note name]]` / `[[Note name|text]]` becomes `[[<id>]]` / `[[<id> | text]]`. Ids and `id | label` forms (what the quote picker writes for items
// of other blygs) pass through untouched. The Studio's own checks (quoted passage not found, item withdrawn, …) come back from its preview; what is
// checked here is what the preview cannot see: a name is not an id (the preview leaves it as literal brackets), a stray embed, a fragment that quotes.
import { checkFragmentBody } from "../core/blyg";
import { BLYG_ID_PATTERN } from "../core/ids";
import { extractWikilinks, maskCode } from "../core/links";
import { routeFor } from "../core/routes";
import { expandWebAddress } from "../core/webAddress";
import { tkIssues, textWithoutTkGrammar } from "../core/tkPublish";
import { leftoverEmbeds, type Directive } from "../core/thread";
import type { NoteEditPort, NoteRef, VaultPort } from "../platform/ports";
import { M } from "../publish/messages";
import { blankTangleMarkers, scanTangle, TANGLE_MAX, type TangleIssue, type TanglePart } from "../tangle/analyse";
import type { Route } from "../settings/schema";
import { readStudioRecord } from "./record";
import type { StudioItemKind } from "./types";

const ID = "[0-9a-hjkmnp-tv-z]{26}";
/** An id, optionally with a label after a bar: already written for the wire. */
const ID_WITH_LABEL = new RegExp(`^(${ID})(?:\\s*\\|.*)?$`);
const ID_VERSION = new RegExp(`^${ID}@v\\d+`);
const EMBED_LINE = /^\s*!\[\[([^[\]\n]+)\]\]\s*$/;
const INLINE_LINK = /\[\[([^[\]|#^\n]+)(?:\|([^[\]\n]*))?\]\]/g;
// A label is everything after the pipe up to the first `]]` (spec 0.4 §10.1): it may hold a single `]`, a pipe, a `[`, but never `]]`.
const LABEL = "(?:(?!\\]\\])[^\\n])*";
const DIRECTIVE_LINE = new RegExp(`^\\s*!\\[\\[(${ID})(?:[ \\t]*\\|[ \\t]*(${LABEL}?))?[ \\t]*\\]\\]\\s*$`);
const ID_LINK = new RegExp(`\\[\\[(${ID})(?:[ \\t]*\\|${LABEL})?\\]\\]`, "g");
const QUOTE_LINE = /^\s*>/;
/** `[[id]]` or `[[id | text]]` with the text captured. */
const ID_LINK_CAPTURE = new RegExp(`\\[\\[(${ID})(?:[ \\t]*\\|[ \\t]*(${LABEL}))?\\]\\]`, "g");

/** One quote of a thread as written: a directive line (`![[id]]` or `![[id | label]]`) and the `>` lines attached to it. */
export interface StudioQuote extends Directive {
  /** The text after the bar, or null (an own item written by name has none). A label means the item is somebody else's, or not in the vault. */
  label: string | null;
}

export type DraftProblem =
  /** Names that cannot become ids (not published in this Studio, withdrawn, an essay …): each message says which. */
  | { kind: "names"; messages: string[] }
  | { kind: "empty" }
  /** AI-generated blocks (`[TK]…[/TK]`): malformed grammar, which the Studio refuses (and an unmatched `[/TK]`, which readers would see as text). */
  | { kind: "tk-errors"; errors: { line: number; reason: string }[] }
  /** An AI-generated block with no text: the Studio refuses to publish it. */
  | { kind: "tk-empty"; lines: number[] }
  | { kind: "too-long"; length: number; cap: number }
  | { kind: "fragment-quote"; line: number }
  /** An embed left in the text that is not a quote: it would reach readers as literal brackets. */
  | { kind: "embeds"; list: string[] }
  /** `[[Name]]` that is not an item: the Studio shows literal brackets. */
  | { kind: "links"; names: string[] }
  /** A line directly under a partial quote with no `>` and no blank line before it: Studio 0.50+ reads it as part of the quote (E9). */
  | { kind: "lazy-quote"; lines: number[] }
  /** A tangle span `![[+ …]]` or a placeholder `[[+ …]]` (Studio 0.63): the Studio makes new items from them and asks first; the plugin cannot confirm that, so it sends nothing. */
  | { kind: "tangle"; lines: number[] }
  /** With tangling on (V1-C): a span or placeholder the Studio would refuse, read as the Studio reads it. */
  | { kind: "tangle-issues"; issues: TangleIssue[] }
  /** With tangling on: a fragment cannot make new items (the Studio makes them in a thread). */
  | { kind: "tangle-fragment"; lines: number[] }
  /** With tangling on: more new items than one publish may make (the Studio's own limit). */
  | { kind: "tangle-cap"; count: number; max: number };

export interface StudioDraft {
  /** The text to send: names turned into ids. When a name could not be turned, the text as written. */
  contentMd: string;
  quotes: StudioQuote[];
  /** Distinct plain item links, `[[id]]`. */
  links: number;
  /** In the order the publish reports them; empty when the text may go on. */
  problems: DraftProblem[];
  /** With tangling on: the spans and placeholders in `contentMd`, in source order (offsets into `contentMd`); empty otherwise. */
  tangle: TanglePart[];
  /** #405: what became of ordinary `[[Note name]]` links to notes of other routes, one line each, for the confirmation window. */
  linkNotes: string[];
}

export interface DraftContext {
  vault: VaultPort;
  routes: Route[];
  /** Vault path of the note being prepared: where relative links are resolved from. */
  fromPath: string;
  /** The Studio's origin, as the note records stamp it. */
  origin: string;
  /** The site's own origin (https), for a plain route's web address template that uses `{site}`; absent in a Studio-only setup. */
  site?: string;
  fragmentCharCap: number;
  /** Tangling is on for this Studio (the `tangle` feature and a contract that has it): spans and placeholders are read, not refused. */
  tangle?: boolean;
}

/** #292: the note's own choice about single line breaks; absent (or anything but "join") keeps them, as ever. */
export const BREAKS_KEY = "blyg_breaks";
export const joinLinesOf = (value: unknown): boolean => value === "join";

type Lookup =
  | { kind: "id"; id: string }
  | { kind: "problem"; message: string }
  | { kind: "leave" }
  /** #405, inline links only: a published page of another route, written as an ordinary Markdown link to its public address. */
  | { kind: "url"; url: string }
  /** #405, inline links only: a note that is not published (or has no address): its words stay, the brackets go, and nothing is blocked. */
  | { kind: "plain" };

const noteRefOf = (path: string): NoteRef => ({ path, name: path.split("/").pop() ?? path, extension: path.split(".").pop() ?? "" });
/** A label goes between `|` and `]]`: no bars, brackets or line breaks, one line of reasonable length. */
export function cleanLabel(text: string, max = 100): string {
  const flat = text.replace(/[|[\]\n\r]/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/**
 * An author's label as the wire carries it (spec 0.4 §10.1: "everything after that pipe up to `]]`, so a label may itself contain a pipe"): the words as written, line breaks and runs of
 * spaces flattened, a `]]` spelled `] ]` as the Studio does, one line of reasonable length. Bars and single brackets stay. (A label the plugin makes up itself, from a post's words, stays `cleanLabel`.)
 */
export function authoredLabel(text: string, max = 100): string {
  const flat = text.replace(/[\n\r]/g, " ").replace(/\s+/g, " ").replace(/\](?=\])/g, "] ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

const stemOf = (path: string): string => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

/**
 * What a `[[Name]]` (or `![[Name]]`) points at. An embed is a quote: only a published item of this Studio can be one, anything else is named as a problem. An ordinary inline
 * link (#405, Florian 2026-12-15) never blocks: a published item of this Studio becomes its id, a page of a plain route with a web address becomes its public link, and a note
 * that is unpublished, withdrawn, of another Studio or has no address stays as plain words (no brackets), so no private note is published or linked.
 */
function lookupName(target: string, embed: boolean, ctx: DraftContext): Lookup {
  const resolved = ctx.vault.resolveLink(target, ctx.fromPath);
  if (!resolved || resolved.extension !== "md") return { kind: "leave" };
  const route = routeFor(ctx.routes, resolved.path);
  if (!route) return { kind: "leave" }; // not in a publish folder: the leftover checks have their say
  if (route.mode === "plain") {
    if (embed) return { kind: "problem", message: M.embedNotBlyg(target) };
    const rel = resolved.path.slice(route.vaultPrefix.length).replace(/\.md$/i, "");
    const url = route.webUrl ? expandWebAddress(route.webUrl, { site: ctx.site, name: stemOf(resolved.path), path: rel }) : undefined;
    return url ? { kind: "url", url } : { kind: "plain" };
  }
  if (route.mode === "blyg") return embed ? { kind: "problem", message: M.studioNotInStudio(target, null) } : { kind: "plain" };
  const record = readStudioRecord(ctx.vault, noteRefOf(resolved.path), ctx.origin);
  switch (record.kind) {
    case "none":
      return embed ? { kind: "problem", message: M.embedNotPublished(target) } : { kind: "plain" };
    case "invalid":
      return { kind: "problem", message: M.studioQuoteDamaged(target, record.problem) }; // a broken record is the writer's to fix, inline or not
    case "other":
      return embed ? { kind: "problem", message: M.studioNotInStudio(target, record.origin) } : { kind: "plain" };
    case "this":
      return record.withdrawn ? (embed ? { kind: "problem", message: M.embedWithdrawn(target) } : { kind: "plain" }) : { kind: "id", id: record.id };
  }
}

/** Names → ids, line by line, outside code. Line numbers never change. */
export function translateStudioNames(contentMd: string, ctx: DraftContext): { text: string; problems: string[]; count: number; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  let count = 0;
  const maskedLines = maskCode(contentMd).split("\n");
  const lines = contentMd.split("\n").map((line, i) => {
    const where = `line ${i + 1}`;
    const masked = maskedLines[i] ?? "";
    const embed = masked === line ? EMBED_LINE.exec(line) : null;
    if (embed) {
      const inner = (embed[1] ?? "").trim();
      if (ID_WITH_LABEL.test(inner) || ID_VERSION.test(inner)) return line; // written for the wire; the leftover checks and the Studio judge it
      const target = (inner.split(/[|#^]/)[0] ?? "").trim();
      if (target === "") return line;
      const found = lookupName(target, true, ctx);
      if (found.kind === "leave") return line;
      if (found.kind === "problem") {
        problems.push(`${where}: ${found.message}`);
        return line;
      }
      if (found.kind !== "id") return line; // an embed is never judged "plain" or "url": only inline links are
      if (/[|#^]/.test(inner)) {
        problems.push(`${where}: ${M.embedForm(inner)}`);
        return line;
      }
      count++;
      return `![[${found.id}]]`;
    }
    // Inline `[[Name]]` or `[[Name|text]]`, found in the code-masked line and replaced at the same place in the real one.
    let out = "";
    let from = 0;
    for (const m of masked.matchAll(INLINE_LINK)) {
      const at = m.index ?? 0;
      if (masked[at - 1] === "!") continue; // an inline embed: the leftover check reports it
      const name = (m[1] ?? "").trim();
      if (name === "" || BLYG_ID_PATTERN.test(name)) continue;
      const found = lookupName(name, false, ctx);
      if (found.kind === "leave") continue;
      if (found.kind === "problem") {
        problems.push(`${where}: ${found.message}`);
        continue;
      }
      if (found.kind === "url" || found.kind === "plain") {
        const shown = cleanLabel(m[2] ?? "") || cleanLabel(name) || name;
        out += line.slice(from, at) + (found.kind === "url" ? `[${shown}](${found.url.replace(/\(/g, "%28").replace(/\)/g, "%29")})` : shown);
        from = at + m[0].length;
        notes.push(found.kind === "url" ? `Link to “${name}” becomes its public address: ${found.url}` : `“${name}” is not published here, so its link is left as plain words.`);
        continue;
      }
      const alias = authoredLabel(m[2] ?? "");
      out += line.slice(from, at) + (alias === "" ? `[[${found.id}]]` : `[[${found.id} | ${alias}]]`);
      from = at + m[0].length;
      count++;
    }
    return out + line.slice(from);
  });
  return { text: lines.join("\n"), problems, count, notes: [...new Set(notes)] };
}

/**
 * The link text of the one note of THIS Studio that holds `id`, or null (none, several, withdrawn, another origin, a name that does not resolve back
 * to that note, or one that would not translate to the same id at publish). The test is `translateStudioNames`' own, so `![[name]]` goes out as `![[id]]`.
 */
export function ownNoteName(id: string, ctx: DraftContext, edit: NoteEditPort): string | null {
  const notes = edit.notesWithBlygId(id).filter((n) => n.extension === "md");
  const only = notes.length === 1 ? notes[0] : undefined;
  if (!only) return null;
  const text = edit.linkText(only, ctx.fromPath);
  const back = ctx.vault.resolveLink(text, ctx.fromPath);
  const found = back && back.path === only.path ? lookupName(text, false, ctx) : null;
  return found && found.kind === "id" && found.id === id && !/[|[\]#^]/.test(text) ? text : null;
}

/**
 * The way back, for pulling a Studio's copy into a note: `![[<id>]]` and `[[<id>]]` / `[[<id> | text]]` become `![[Note name]]` and
 * `[[Note name]]` / `[[Note name|text]]` where a note of THIS Studio holds that id, once (the same test `translateStudioNames` applies the other
 * way, so the text goes out again as it came in). An id with no such note, a withdrawn one, an ambiguous one and every `id | label` quote of
 * another blyg stay as they are: ids stay valid. `left` counts the ids kept.
 */
export function namesFromIds(contentMd: string, ctx: DraftContext, edit: NoteEditPort): { text: string; named: number; left: number } {
  const memo = new Map<string, string | null>();
  const nameOf = (id: string): string | null => {
    if (!memo.has(id)) memo.set(id, ownNoteName(id, ctx, edit));
    return memo.get(id) ?? null;
  };
  let named = 0;
  let left = 0;
  const masked = maskCode(contentMd).split("\n");
  const lines = contentMd.split("\n").map((line, i) => {
    const m = masked[i] === line ? DIRECTIVE_LINE.exec(line) : null;
    if (m) {
      if ((m[2] ?? "").trim() !== "") return line; // `id | label`: another blyg's item
      const name = nameOf(m[1] ?? "");
      if (name === null) {
        left++;
        return line;
      }
      named++;
      return `![[${name}]]`;
    }
    let out = "";
    let from = 0;
    for (const link of (masked[i] ?? "").matchAll(ID_LINK_CAPTURE)) {
      const at = link.index ?? 0;
      if ((masked[i] ?? "")[at - 1] === "!") continue;
      const name = nameOf(link[1] ?? "");
      if (name === null) {
        left++;
        continue;
      }
      const alias = (link[2] ?? "").trim();
      out += line.slice(from, at) + (alias === "" ? `[[${name}]]` : `[[${name}|${alias}]]`);
      from = at + link[0].length;
      named++;
    }
    return out + line.slice(from);
  });
  return { text: lines.join("\n"), named, left };
}

/** The directive lines of a text with their attached quote lines, outside code: `![[id]]` or `![[id | label]]` alone on a line. */
export function scanStudioQuotes(contentMd: string): { quotes: StudioQuote[]; links: number } {
  const lines = contentMd.split("\n");
  const masked = maskCode(contentMd).split("\n");
  const quotes: StudioQuote[] = [];
  const taken = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    const m = DIRECTIVE_LINE.exec(masked[i] ?? "");
    if (!m) continue;
    let j = i + 1;
    const run: string[] = [];
    while (j < lines.length && QUOTE_LINE.test(lines[j] ?? "")) {
      run.push((lines[j] ?? "").replace(/^\s*>\s?/, ""));
      j++;
    }
    const label = authoredLabel(m[2] ?? "");
    quotes.push({ id: m[1] ?? "", quoteMd: run.length > 0 ? run.join("\n") : null, line: i + 1, label: label === "" ? null : label });
    for (let k = i; k < j; k++) taken.add(k);
    i = j - 1;
  }
  const ids = new Set<string>();
  masked.forEach((line, i) => {
    if (taken.has(i)) return;
    for (const m of line.matchAll(ID_LINK)) {
      if (line[(m.index ?? 0) - 1] !== "!") ids.add(m[1] ?? "");
    }
  });
  return { quotes, links: ids.size };
}

/**
 * Everything the plugin can decide about this text without asking the Studio. `contentMd` is the note's body as a publish would take it
 * (frontmatter off, `%%` comments out, normalised).
 */
export function prepareStudioText(contentMd: string, kind: StudioItemKind, ctx: DraftContext): StudioDraft {
  const problems: DraftProblem[] = [];
  // First, so that the cause is named: the span would otherwise be read as a note name that does not exist.
  if (ctx.tangle !== true) {
    const tangled = tangleLines(contentMd);
    if (tangled.length > 0) problems.push({ kind: "tangle", lines: tangled });
  }
  // AI-generated blocks go out unchanged (the Studio strips and discloses them); only what it would refuse is stopped here.
  const tk = tkIssues(contentMd);
  if (tk.errors.length > 0) problems.push({ kind: "tk-errors", errors: tk.errors });
  if (tk.empty.length > 0) problems.push({ kind: "tk-empty", lines: tk.empty });
  const translated = translateStudioNames(contentMd, ctx);
  const linkNotes = translated.problems.length > 0 ? [] : translated.notes;
  if (translated.problems.length > 0) problems.push({ kind: "names", messages: translated.problems });
  const translatedText = translated.problems.length > 0 ? contentMd : translated.text;
  // Line breaks are kept as the author sees them, unless the note says `blyg_breaks: join` (#292: a hard-wrapped note joins its lines into paragraphs, as the Studio's renderer does); the cap below counts the text as it is sent. The lines of a span are not touched: they are the new item's words.
  const keep = (t: string): string => (joinLinesOf(ctx.vault.frontmatterValue(noteRefOf(ctx.fromPath), BREAKS_KEY)) ? t : keepLineBreaks(t));
  const spans = ctx.tangle === true ? scanTangle(translatedText).parts.filter((p) => p.kind === "span") : [];
  let text = "";
  if (spans.length === 0) text = keep(translatedText);
  else {
    let at = 0;
    for (const span of spans) {
      text += keep(translatedText.slice(at, span.start)) + translatedText.slice(span.start, span.end);
      at = span.end;
    }
    text += keep(translatedText.slice(at));
  }
  const scan = ctx.tangle === true ? scanTangle(text) : null;
  if (scan) {
    if (scan.issues.length > 0) problems.push({ kind: "tangle-issues", issues: scan.issues });
    else if (kind === "fragment" && scan.count > 0) problems.push({ kind: "tangle-fragment", lines: scan.parts.map((p) => p.line) });
    else if (scan.overCap) problems.push({ kind: "tangle-cap", count: scan.count, max: TANGLE_MAX });
  }
  const parts = scan?.parts ?? [];

  if (kind === "fragment") {
    // The Studio counts the cap on the text it publishes, the grammar of AI-generated blocks already stripped.
    const body = checkFragmentBody(textWithoutTkGrammar(text), ctx.fragmentCharCap);
    if (!body.ok) problems.push(body.reason === "empty" ? { kind: "empty" } : { kind: "too-long", length: body.length, cap: body.cap });
  } else if (text === "") {
    problems.push({ kind: "empty" });
  }

  const { quotes, links } = scanStudioQuotes(text);
  if (kind === "thread") {
    const lazy = lazyQuoteLines(text);
    if (lazy.length > 0) problems.push({ kind: "lazy-quote", lines: lazy });
  }
  const first = quotes[0];
  if (kind === "fragment" && first) problems.push({ kind: "fragment-quote", line: first.line });
  // The markers of a span or placeholder are not embeds or links by name: what is inside them is read like any text.
  const checked = parts.length > 0 ? blankTangleMarkers(text, parts) : text;
  const stray = leftoverEmbeds(checked, quotes);
  if (stray.length > 0) problems.push({ kind: "embeds", list: stray });
  const names = extractWikilinks(checked)
    .filter((l) => !l.embed)
    .map((l) => `[[${l.target}]]`);
  if (names.length > 0) problems.push({ kind: "links", names });
  return { contentMd: text, quotes, links, problems, tangle: parts, linkNotes };
}

/** Lines (1-based) with a tangle span `![[+ …]]` or a placeholder `[[+ …]]`, outside code (the Studio leaves those inert too). */
export function tangleLines(contentMd: string): number[] {
  const lines: number[] = [];
  maskCode(contentMd).split("\n").forEach((line, i) => {
    if (/\[\[\+/.test(line)) lines.push(i + 1);
  });
  return lines;
}

const RESERVED_DIRECTIVE_LINE = new RegExp(`^\\s*!\\[\\[${ID}@v\\d+\\]\\]\\s*$`);
/** Lines that CommonMark ends a blockquote on even without a blank line (they interrupt a paragraph). Anything not listed here continues it. */
const ENDS_QUOTE = [
  /^ {0,3}#{1,6}(\s|$)/, // ATX heading
  /^ {0,3}(`{3,}|~{3,})/, // code fence
  /^ {0,3}([-*_])(\s*\1){2,}\s*$/, // thematic break
  /^ {0,3}[-*+]\s+\S/, // bullet item with content (an empty one cannot interrupt a paragraph)
  /^ {0,3}1[.)]\s+\S/, // ordered list starting at 1 (only that can interrupt a paragraph)
  /^ {0,3}<[a-zA-Z/!?]/, // html block start (conservative: some kinds cannot interrupt a paragraph, and then this refuses nothing extra)
];

/**
 * Lines (1-based) that sit directly under a directive's `>` run with no blank line and no `>` of their own. Studio 0.50 and later take
 * CommonMark's blockquote extent for a partial quote, lazy continuation included, so such a line is part of the QUOTED passage; Studio 0.49
 * and the plugin's own reading took it for the author's words. A directive line (or the reserved `![[id@vN]]` form) is never a continuation
 * line (spec §10.1, ninth revision): it ends the selection. The block starts above end a quote too. Where unsure the line is reported: better
 * to refuse than to publish someone's quoted words as one's own (docs/plans/E9-thread-quote-extent.md).
 */
export function lazyQuoteLines(contentMd: string): number[] {
  const lines = contentMd.split("\n");
  const masked = maskCode(contentMd).split("\n");
  const found: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!DIRECTIVE_LINE.test(masked[i] ?? "")) continue;
    let j = i + 1;
    while (j < lines.length && QUOTE_LINE.test(lines[j] ?? "")) j++;
    if (j === i + 1) continue; // a whole quotation: no passage, no extent to worry about
    const next = lines[j];
    if (next !== undefined && next.trim() !== "" && !DIRECTIVE_LINE.test(next) && !RESERVED_DIRECTIVE_LINE.test(next) && !ENDS_QUOTE.some((re) => re.test(next))) found.push(j + 1);
    i = j - 1;
  }
  return found;
}

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;
/** Lines that are not running paragraph text: they start or are a block of their own, where a line break needs no help. */
const NOT_PLAIN = [
  /^\s{0,3}#{1,6}(\s|$)/, // heading
  /^\s*([-*+]|\d{1,9}[.)])\s/, // list item
  /^\s*>/, // quote line (a thread's attached passage lines too)
  /^\s*\|/, // table row
  /^\s{0,3}([-*_])(\s*\1){2,}\s*$/, // thematic break
  /^\s*(=+|-+)\s*$/, // setext underline
  /^( {4}|\t)/, // indented code
  /^\s*</, // html block
  /^\s*!\[\[/, // a quote directive
  /^\s*\[\^?[^\]]+\]:\s/, // footnote or link reference definition
];
const isPlain = (line: string): boolean => line.trim() !== "" && !NOT_PLAIN.some((re) => re.test(line));
const endsWithBreak = (line: string): boolean => / {2,}$/.test(line) || line.endsWith("\\");

/**
 * Obsidian shows a single line break inside a paragraph as a break; CommonMark, and so a Studio's renderer (`breaks: false`), turns it into a space
 * ("Line1⏎Line2" reads "Line1 Line2" on the page; found in the S2 device test, 2026-10-23). The site's old renderer kept such breaks (remark-breaks), so this
 * keeps what the author sees: where two plain paragraph lines follow each other, the first gets a Markdown hard break (two trailing spaces). Code,
 * lists, quotes, tables, headings, html and quote directives are left alone. The note in the vault is never changed; the text sent is.
 */
export function keepLineBreaks(text: string): string {
  const lines = text.split("\n");
  let fence: { char: string; length: number } | null = null;
  const inCode: boolean[] = lines.map((line) => {
    const m = FENCE_LINE.exec(line);
    if (fence) {
      if (m && m[1]?.[0] === fence.char && (m[1]?.length ?? 0) >= fence.length && line.trim() === m[1]) fence = null;
      return true;
    }
    if (m) {
      fence = { char: m[1]?.[0] ?? "`", length: m[1]?.length ?? 3 };
      return true;
    }
    return false;
  });
  return lines
    .map((line, i) => {
      const next = lines[i + 1];
      if (next === undefined || inCode[i] || inCode[i + 1]) return line;
      return isPlain(line) && isPlain(next) && !endsWithBreak(line) ? `${line}  ` : line;
    })
    .join("\n");
}

/** The message a publish refuses with for the first problem (the wording the other refusals use). */
export function refusalFor(problem: DraftProblem): string {
  switch (problem.kind) {
    case "names":
      return M.itemProblems(problem.messages);
    case "empty":
      return M.emptyBody;
    case "tk-errors":
      return M.tkErrors(problem.errors);
    case "tk-empty":
      return M.tkEmpty(problem.lines);
    case "too-long":
      return M.tooLong(problem.length, problem.cap);
    case "fragment-quote":
      return M.fragmentQuotes(problem.line);
    case "embeds":
      return M.embedsLeft(problem.list);
    case "links":
      return M.studioLinks(problem.names.slice(0, 5));
    case "lazy-quote":
      return M.lazyQuote(problem.lines);
    case "tangle":
      return M.tangleSpans(problem.lines);
    case "tangle-issues":
      return M.tangleIssues(problem.issues);
    case "tangle-fragment":
      return M.tangleFragment(problem.lines);
    case "tangle-cap":
      return M.tangleCap(problem.count, problem.max);
  }
}

/** The same problems as short lines for the panel. */
export function panelLines(problems: DraftProblem[]): string[] {
  return problems.flatMap((p): string[] => {
    switch (p.kind) {
      case "names":
        return p.messages;
      case "empty":
        return ["The note is empty: write something first."];
      case "tk-errors":
        return p.errors.map((e) => `Line ${e.line}: AI-generated block: ${e.reason}.`);
      case "tk-empty":
        return p.lines.map((n) => `Line ${n}: an AI-generated block with no text (the Studio would refuse it).`);
      case "too-long":
        return [`Too long for a fragment: ${p.length} characters, the limit is ${p.cap}. Shorten it, or make it a thread.`];
      case "fragment-quote":
        return [`Line ${p.line} quotes another item, which only a thread can do (add the property blyg_kind: thread before the first publish).`];
      case "embeds":
        return p.list.map((e) => `${e}: an embed the Studio would show as literal brackets`);
      case "links":
        return [`Links to notes the Studio does not have: ${p.names.slice(0, 3).join(", ")}${p.names.length > 3 ? ", …" : ""}.`];
      case "tangle":
        return p.lines.map((n) => `Line ${n} has a tangle span or placeholder (“[[+ …]]”): the Studio makes those, and asks before it creates the new items.`);
      case "tangle-issues":
        return p.issues.map((i) => `Line ${i.line}: ${M.tangleReason(i.code)}.`);
      case "tangle-fragment":
        return [`Line ${p.lines[0] ?? 1} makes a new item, which only a thread can do (add the property blyg_kind: thread before the first publish).`];
      case "tangle-cap":
        return [`This text makes ${p.count} new items; one publish may make at most ${p.max}.`];
      case "lazy-quote":
        return p.lines.map((n) => `Line ${n} sits directly under a quote with no “>”: newer Studios read it as part of the quote. Add a blank line before it, or put “>” in front.`);
    }
  });
}
