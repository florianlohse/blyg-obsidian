// Where "Manage in Studio" and "find blygs" send the reader. Pure; the plugin opens them in the browser, never fetches them.
import { studioAddress } from "../studio/address";

/** The public directory of blygs (its own page lists them, and `/blygs.json` is the machine-readable form, which the plugin does not read). */
export const BLYGGER_DIRECTORY_URL = "https://blygger.com/";

/** The user's Studio, as a page to open (the Studio's own front door; its owner pages are reached from there), or null when the settings give no usable address. */
export function studioHomeUrl(settings: { baseUrl: string; mount: string }): string | null {
  return studioAddress(settings)?.origin ?? null;
}
