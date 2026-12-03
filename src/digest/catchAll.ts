// One catch-all section on the page (#328). The record and the synced edition keep their own names ("Other" from the AI or from a story no section held, "Mixed bag" for the posts no
// section holds); at draw time every catch-all-like section and every unplaced single post is drawn under ONE heading, "Other posts". Pure; nothing here is stored or sent.
import { OTHER_NAME, type Section } from "./sections";

export const CATCH_ALL = "Other posts";
const NAMES = new Set(["other", "others", "other posts", "mixed bag", "misc", "miscellaneous"]);

/** A section name that means "the rest" (case and spacing ignored). */
export const isCatchAll = (name: string): boolean => NAMES.has(name.trim().toLowerCase());

/**
 * The sections as the page draws them: every catch-all-like section merged into one (named OTHER_NAME inside, so the page order keeps it last; shown as CATCH_ALL), plus `unplaced`
 * (single posts no section holds). A story or post is in at most one place; groups and lines of the merged sections are kept. No catch-all is made when nothing falls into it.
 */
export function mergeCatchAll(sections: readonly Section[], unplaced: readonly string[]): Section[] {
  const keep = sections.filter((s) => !isCatchAll(s.name));
  const rest = sections.filter((s) => isCatchAll(s.name));
  const ids = [...new Set(rest.flatMap((s) => s.ids))];
  const posts = [...new Set([...rest.flatMap((s) => s.posts ?? []), ...unplaced])];
  if (ids.length + posts.length === 0) return keep;
  const lines = Object.assign({}, ...rest.map((s) => s.lines ?? {})) as Record<string, string>;
  const seen = new Set<string>();
  const groups = rest.flatMap((s) => s.groups ?? []).filter((g) => !seen.has(g.id) && !!seen.add(g.id));
  return [...keep, { name: OTHER_NAME, ids, posts, ...(Object.keys(lines).length ? { lines } : {}), ...(groups.length ? { groups } : {}) }];
}
