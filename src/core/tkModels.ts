// The models the "AI-generated blocks" picker offers (feature `tk`): a catalog of public model names, the person's choice from it, and ids they typed
// themselves (pure, no Obsidian API). The id is what is written into the note (`[TK]impyrt <id>=…[/TK]`) and reaches the Studio as `generated[].model`;
// the label is only for the picker. Product names (`notebooklm`, `chatgpt`) are accepted as ids on purpose: the protocol says "model, if known" and does not
// define the format. The honest alternative, no model named, is always offered by the picker too.
//
// Catalog check, 2026-12-10: the four Claude ids are printed in the "Latest models" table of the Claude API docs. The Gemini and OpenAI pages could not be
// opened from the build session (hosts blocked), so those ids come from search results of the providers' own docs pages and are NOT confirmed there. Gemini 4
// names disagreed between sources and are left out; the person can add any id in the settings.
import { isValidModelToken } from "./tk";

export type TkFamily = "claude" | "gemini" | "openai" | "other";

export interface TkModel {
  id: string;
  label: string;
  family: TkFamily;
}

export const TK_CATALOG: readonly TkModel[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", family: "claude" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", family: "claude" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", family: "claude" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2", family: "claude" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", family: "gemini" },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (preview)", family: "gemini" },
  { id: "notebooklm", label: "NotebookLM", family: "gemini" },
  { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", family: "openai" },
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", family: "openai" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", family: "openai" },
  { id: "chatgpt", label: "ChatGPT (model not known)", family: "openai" },
];

/** What a fresh install offers: three Claude, one Gemini, one ChatGPT. */
export const DEFAULT_TK_MODELS: readonly string[] = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "gemini-3.8-flash", "chatgpt"];

export interface TkSettings {
  /** Ids the picker shows, in order (catalog ids and custom ids). */
  models: string[];
  /** Ids the person typed. */
  custom: string[];
  /** The id chosen last; the picker lists it first. */
  last?: string;
}

export function defaultTkSettings(): TkSettings {
  return { models: [...DEFAULT_TK_MODELS], custom: [] };
}

const dedupe = (xs: string[]): string[] => [...new Set(xs)];
const strings = (raw: unknown): string[] | null => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : null);

/** Read the stored value: bad or odd ids are dropped, an id not in the catalog or the custom list is dropped, a missing value is the default. */
export function cleanTkSettings(raw: unknown): TkSettings {
  const o = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const custom = dedupe((strings(o.custom) ?? []).map((s) => s.trim()).filter((s) => isValidModelToken(s) && !TK_CATALOG.some((m) => m.id === s)));
  const known = (id: string): boolean => TK_CATALOG.some((m) => m.id === id) || custom.includes(id);
  const listed = strings(o.models);
  const models = listed === null ? [...DEFAULT_TK_MODELS] : dedupe(listed.map((s) => s.trim()).filter(known));
  const last = typeof o.last === "string" && known(o.last.trim()) ? { last: o.last.trim() } : {};
  return { models, custom, ...last };
}

export function modelInfo(tk: TkSettings, id: string): TkModel {
  return TK_CATALOG.find((m) => m.id === id) ?? { id, label: id, family: "other" };
}

/** The picker's models: the enabled ones in settings order, the last used first. */
export function pickerModels(tk: TkSettings): TkModel[] {
  const ids = tk.last !== undefined && tk.models.includes(tk.last) ? [tk.last, ...tk.models.filter((m) => m !== tk.last)] : tk.models;
  return ids.map((id) => modelInfo(tk, id));
}

export function setModelEnabled(tk: TkSettings, id: string, on: boolean): TkSettings {
  const has = tk.models.includes(id);
  if (on && !has) return { ...tk, models: [...tk.models, id] };
  if (!on && has) return { ...tk, models: tk.models.filter((m) => m !== id) };
  return tk;
}

export type AddCustom = { ok: true; tk: TkSettings } | { ok: false; message: string };

/** Add an id the person typed; it is shown in the picker at once. A catalog id is not added twice (it is only switched on). */
export function addCustomModel(tk: TkSettings, raw: string): AddCustom {
  const id = raw.trim();
  if (!isValidModelToken(id)) return { ok: false, message: "A model id is one word of letters, digits and . _ : / + - (at most 64 characters), with no spaces, brackets or =." };
  if (TK_CATALOG.some((m) => m.id === id)) return { ok: true, tk: setModelEnabled(tk, id, true) };
  if (tk.custom.includes(id)) return { ok: true, tk: setModelEnabled(tk, id, true) };
  return { ok: true, tk: { ...tk, custom: [...tk.custom, id], models: [...tk.models, id] } };
}

export function removeCustomModel(tk: TkSettings, id: string): TkSettings {
  const next: TkSettings = { models: tk.models.filter((m) => m !== id), custom: tk.custom.filter((m) => m !== id) };
  return tk.last !== undefined && tk.last !== id ? { ...next, last: tk.last } : next;
}
