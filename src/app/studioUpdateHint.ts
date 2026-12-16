// The Settings line "A newer Studio is available" (#277). Reads the manifest (public) for the running version and `GET /update-state` for the newest release
// the Studio has seen; nothing is shown when either is missing, the Studio does not offer the operation, or any call fails. Read only, never blocks the page.
import type { App } from "obsidian";
import { obsidianKeychain, windowTimers } from "../platform/obsidianPorts";
import { obsidianTransport } from "../platform/obsidianTransport";
import { readToken } from "../platform/token";
import { studioAddress } from "../studio/address";
import { createStudioClient } from "../studio/client";
import { createStudioHttp } from "../studio/http";
import { studioUpdateHintFor } from "../studio/updateState";

export async function studioUpdateHint(app: App, settings: { baseUrl: string; mount: string; tokenSecretName: string }): Promise<string | null> {
  try {
    const address = studioAddress(settings);
    if (!address) return null;
    const token = readToken(obsidianKeychain(app), settings.tokenSecretName, "Studio");
    if (!token.ok) return null;
    const http = createStudioHttp({ transport: obsidianTransport, timers: windowTimers, address });
    return await studioUpdateHintFor(createStudioClient({ http, token: token.token }));
  } catch {
    return null;
  }
}
