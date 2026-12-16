// #220 / #272: the "Audience" block of an item in the panel: who can see it (Visibility) and who sees the replies and quotes that answer it (Public responses). Pure: the words, the choices and the
// consequence sheet's text. What the Studio does was checked against a local Studio 0.80.0 (2026-12-16): the responses list is a per-item choice (`default`, `show`, `hide`) set with
// `PATCH /items/{id}` that makes no new version and can be changed back at any time; visibility only goes one way: a draft becomes public by publishing, a public item can never be made
// private again (the Studio refuses: "withdraw it instead"), and a private (notebook) item needs the extra permission `owner:private`, which this plugin does not use.
import type { StudioResponsesMode } from "../studio/types";

export interface Audience {
  /** What the Studio last said the item is. */
  visibility: "draft" | "public" | "withdrawn";
  /** Who sees the responses list; null when the Studio did not say. */
  responses: StudioResponsesMode | null;
  /** The revision the facts were read at (the change says which revision it acts on). */
  revision: number;
}

export const RESPONSES_CHOICES: ReadonlyArray<{ value: StudioResponsesMode; label: string }> = [
  { value: "default", label: "Studio's setting" },
  { value: "show", label: "Show" },
  { value: "hide", label: "Hide" },
];

/** The Visibility line, in words. */
export function visibilityLine(a: Audience): string {
  if (a.visibility === "public") return "Public: anyone with the address can read it. It can never be made private again; withdraw it to take it down (the address stays, with a notice).";
  if (a.visibility === "withdrawn") return "Withdrawn: the address shows a notice, not the text. Publish again to bring it back.";
  return "Draft: only you can see it. Publishing makes it public.";
}

/** What the responses setting means for the person, said before it is changed. */
export function responsesLine(mode: StudioResponsesMode | null): string {
  if (mode === "show") return "The item's page lists verified responses: the posts of other blygs that quote, answer or link to it.";
  if (mode === "hide") return "The item's page shows no list of responses. You still see them in the reader's Mentions.";
  if (mode === "default") return "Your Studio's own setting decides whether the item's page lists verified responses.";
  return "The Studio did not say who sees the list of responses.";
}

export interface ConsequenceSheet {
  title: string;
  /** One line per effect, each a plain sentence. */
  lines: string[];
  /** The confirm button. */
  confirm: string;
}

/** The sheet shown before the responses setting changes; null when nothing would change. */
export function responsesSheet(from: StudioResponsesMode | null, to: StudioResponsesMode, visibility: Audience["visibility"]): ConsequenceSheet | null {
  if (from === to) return null;
  const lines: string[] = [];
  if (to === "show") lines.push("From now on this item's page lists verified responses: who quoted, answered or linked to it, with their name and blyg. Anyone who can open the page sees them.");
  else if (to === "hide") lines.push("From now on this item's page lists no responses. Readers of the page no longer see who quoted or answered it. You still see them in the reader's Mentions.");
  else lines.push("From now on your Studio's own setting decides whether this item's page lists verified responses.");
  if (visibility !== "public") lines.push("The item is not public yet, so nothing changes for readers until it is published.");
  lines.push("No new version is made and the text is not touched. You can change this back at any time.");
  return { title: to === "show" ? "Show responses on this item?" : to === "hide" ? "Hide responses on this item?" : "Use the Studio's setting for responses?", lines, confirm: to === "show" ? "Show responses" : to === "hide" ? "Hide responses" : "Use the Studio's setting" };
}
