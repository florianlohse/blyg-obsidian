// One more try when a digest request got NO answer: the transport rejected (Obsidian's requestUrl rejects only when no HTTP status came back: a dropped connection, a network change,
// the app suspended on a phone). An answer of any status is never retried here: a refused key, a rate limit, a provider fault and an unreadable answer have their own handling.
// A request to the model is a plain completion, so asking again is safe; the cost is one more request's tokens at most (when the answer was lost on its way back).
import { redact } from "../platform/redact";
import type { RawRequest, RawResponse, RawTransport } from "../platform/http";

/** How long to wait before the second try: long enough for a network switch to settle. */
export const RETRY_DELAY_MS = 4000;

const realSleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

/** What went wrong, short and free of the key (the transport's message, one line), for the event log. */
export function whyNoAnswer(e: unknown, key: string): string {
  const raw = e instanceof Error ? e.message : String(e);
  return redact(raw, [key]).replace(/\s+/g, " ").trim().slice(0, 120) || "no message";
}

/**
 * Send `request`; when the transport rejects, wait and send the same request once more. Rejects with the second error when that fails too. `note` receives the log lines
 * (what happened, never the key); `sleep` is injectable for tests.
 */
export async function sendWithOneRetry(
  transport: RawTransport,
  request: RawRequest,
  o: { key: string; note?: (text: string) => void; sleep?: (ms: number) => Promise<void>; delayMs?: number },
): Promise<RawResponse> {
  try {
    return await transport(request);
  } catch (first) {
    const delay = o.delayMs ?? RETRY_DELAY_MS;
    o.note?.(`no answer (${whyNoAnswer(first, o.key)}); trying once more in ${Math.round(delay / 1000)} s`);
    await (o.sleep ?? realSleep)(delay);
    try {
      return await transport(request);
    } catch (second) {
      o.note?.(`no answer the second time either (${whyNoAnswer(second, o.key)})`);
      throw second;
    }
  }
}
