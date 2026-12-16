// #265: which quotes of one of the owner's threads have a newer version at their source. Read only: `GET /items/{id}/freshness` reports, nothing here refreshes
// (the Studio's refresh republishes the thread, and its dirty check misses edits that were never sent from the vault, so the plugin offers no button for it).
import type { StudioResult } from "./types";

export type QuoteStatus = "current" | "refreshable" | "behind" | "passage-missing" | "unresolvable" | "retained";

export interface QuoteFreshnessRow {
  id: string;
  origin: string | null;
  status: QuoteStatus;
}

export interface QuoteFreshnessReport {
  /** Quotes whose source has a newer version than the thread shows (the Studio's own count). */
  stale: number;
  quotes: QuoteFreshnessRow[];
}

const STATUSES: ReadonlySet<string> = new Set(["current", "refreshable", "behind", "passage-missing", "unresolvable", "retained"]);

/** The Studio's answer as the plugin keeps it; null when it is not the shape the contract describes. A row of a kind the plugin does not know is dropped, not guessed. */
export function readQuoteFreshness(json: unknown): QuoteFreshnessReport | null {
  if (typeof json !== "object" || json === null) return null;
  const j = json as Record<string, unknown>;
  if (!Array.isArray(j.quotes) || typeof j.stale !== "number") return null;
  const quotes: QuoteFreshnessRow[] = [];
  for (const row of j.quotes) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.status !== "string" || !STATUSES.has(r.status)) continue;
    quotes.push({ id: r.id, origin: typeof r.origin === "string" ? r.origin : null, status: r.status as QuoteStatus });
  }
  return { stale: Math.max(0, Math.floor(j.stale)), quotes };
}

/** The statuses that mean "the source has moved on" (the ones the panel counts): a newer version exists, or the passage quoted is gone from it. */
export function movedOn(row: QuoteFreshnessRow): boolean {
  return row.status === "refreshable" || row.status === "behind" || row.status === "passage-missing";
}

/** One short sentence for the panel; "" when every quote is current (nothing to say) or nothing could be read. */
export function quoteFreshnessLine(report: QuoteFreshnessReport | null): string {
  if (report === null) return "";
  const n = Math.max(report.stale, report.quotes.filter(movedOn).length);
  if (n === 0) return "";
  return n === 1 ? "1 quote has a newer version at its source" : `${n} quotes have a newer version at their source`;
}

export type QuoteFreshnessResult = StudioResult<QuoteFreshnessReport>;
