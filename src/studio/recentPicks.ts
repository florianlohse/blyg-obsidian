// The Insert quote / Insert link picker after reading (hub #324). Pure: main.ts keeps the file, src/ui/StudioPicker.ts draws.
//
// What it keeps: only the ids of the last posts the person opened in the Reader (from the Feed or the Daily), in the plugin's own folder (`recent-views.json`, next
// to the reader's cache), for the Studio they came from. No text of anybody: the words shown in the picker come from the reader's own cache (src/ui/readerCache.ts),
// which already holds those posts under the same rules. Not in the synced settings. No AI, no setting.
import { plainText } from "../ui/defang";
import type { StudioPick } from "./picker";
import type { ReadingPost } from "./reading";
import { cleanLabel } from "./text";

/** How many viewed posts are remembered. */
export const MAX_RECENT = 30;
const TITLE_CHARS = 120;

export interface ViewedRef {
  /** The subscription ("" for the owner's own item). */
  s: string;
  /** The post's id. */
  r: string;
}

export interface RecentFile {
  v: 1;
  origin: string;
  refs: ViewedRef[];
}

/** The list with `post` put first (newest viewed), once, and no longer than MAX_RECENT. */
export function noteViewed(list: readonly ViewedRef[], post: Pick<ReadingPost, "subscriptionId" | "remoteId">): ViewedRef[] {
  return [{ s: post.subscriptionId, r: post.remoteId }, ...list.filter((x) => !(x.s === post.subscriptionId && x.r === post.remoteId))].slice(0, MAX_RECENT);
}

export const recentFileOf = (refs: readonly ViewedRef[], origin: string): RecentFile => ({ v: 1, origin, refs: refs.slice(0, MAX_RECENT).map((x) => ({ s: x.s, r: x.r })) });

/** What is read back is rebuilt field by field; a file of another Studio, or a broken one, is an empty history. */
export function parseRecent(raw: unknown, origin: string): ViewedRef[] {
  if (typeof raw !== "object" || raw === null) return [];
  const file = raw as Record<string, unknown>;
  if (file.v !== 1 || file.origin !== origin || !Array.isArray(file.refs)) return [];
  const out: ViewedRef[] = [];
  for (const row of file.refs.slice(0, MAX_RECENT)) {
    if (typeof row !== "object" || row === null) continue;
    const { s, r } = row as Record<string, unknown>;
    if (typeof s === "string" && typeof r === "string" && r !== "") out.push({ s, r });
  }
  return out;
}

/** A note's first words with the Markdown syntax gone: links to their text, aliases to the alias, embeds, headings, quotes, list marks and emphasis dropped. */
export function cleanPreview(md: string): string {
  return md
    .replace(/!\[\[[^\]\n]*\]\]/g, " ")
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/\[\[([^\]|\n]*)\|([^\]\n]*)\]\]/g, "$2")
    .replace(/\[\[([^\]\n]*)\]\]/g, "$1")
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)+/gm, "")
    .replace(/(\*\*|__|~~|==|[*_`])/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** One cached post as a picker row: the first words as plain text, who wrote it and where. */
export function postPick(p: ReadingPost): StudioPick {
  const text = plainText(p.contentHtml);
  const title = text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS - 1).trimEnd()}…` : text;
  const own = p.subscriptionId === "";
  return {
    source: "studio",
    id: p.remoteId,
    kind: p.kind,
    title: title !== "" ? title : "(no text)",
    detail: own ? `In your Studio · ${p.kind}` : `${[p.authorName, p.subscriptionTitle].filter((x): x is string => !!x && x !== "").join(" · ") || "Another blyg"} · ${p.kind}`,
    subscriptionId: own ? null : p.subscriptionId,
    label: cleanLabel(!own && p.subscriptionTitle !== "" ? `${p.subscriptionTitle}: ${text}` : text),
    ...(own ? { origin: null } : {}),
    version: p.version,
  };
}

const observed = (p: ReadingPost): number => Date.parse(p.observedAt) || 0;

/**
 * The list for an empty search: the posts viewed most recently first (Feed and Daily share one history), then the vault's notes of this Studio (already newest
 * first), then the newest of the other posts the reader holds, so a person who has opened nothing yet still sees something useful and the same order every time.
 */
export function emptySearchPicks(input: { recent: readonly ViewedRef[]; posts: readonly ReadingPost[]; own: readonly StudioPick[]; max: number }): StudioPick[] {
  const eligible = input.posts.filter((p) => !p.withdrawn);
  const byRef = new Map(eligible.map((p) => [`${p.subscriptionId}/${p.remoteId}`, p] as const));
  const out: StudioPick[] = [];
  const seen = new Set<string>();
  const add = (pick: StudioPick): void => {
    if (!seen.has(pick.id)) {
      seen.add(pick.id);
      out.push(pick);
    }
  };
  for (const ref of input.recent) {
    const post = byRef.get(`${ref.s}/${ref.r}`);
    if (post) add(postPick(post));
  }
  for (const pick of input.own) add(pick);
  const rest = [...eligible].sort((a, b) => observed(b) - observed(a) || (a.remoteId < b.remoteId ? -1 : 1));
  for (const post of rest) add(postPick(post));
  return out.slice(0, input.max);
}

/** How well the row's text matches what was typed: exact title, title starts with it, a whole word, anywhere; every word of the query counts. */
function relevance(pick: StudioPick, query: string): number {
  const q = query.toLowerCase().trim().replace(/\s+/g, " ");
  if (q === "") return 0;
  const title = pick.title.toLowerCase();
  let score = title === q ? 100 : title.startsWith(q) ? 50 : 0;
  for (const word of q.split(" ")) {
    const hay = `${title} ${(pick.name ?? "").toLowerCase()}`;
    const at = hay.indexOf(word);
    if (at < 0) continue;
    score += new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u").test(hay) ? 10 : 3;
    if (title.includes(word)) score += 2;
  }
  return score;
}

/** Typed text: the best textual match first; among equals the more recently viewed, then the order the rows came in (vault notes newest first, then the search's). */
export function rankPicks(picks: readonly StudioPick[], query: string, recent: readonly ViewedRef[]): StudioPick[] {
  const viewed = new Map(recent.map((x, i) => [x.r, i] as const));
  return picks
    .map((pick, order) => ({ pick, order, score: relevance(pick, query), seen: viewed.get(pick.id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => b.score - a.score || a.seen - b.seen || a.order - b.order)
    .map((x) => x.pick);
}
