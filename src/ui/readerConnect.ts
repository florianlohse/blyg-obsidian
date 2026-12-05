// What the Reader says before a Studio is connected (Hub #241, option A): the four steps in the Reader itself, with "Check connection" and "Open plugin settings".
// The settings stay the one place that holds the values; this only tells the steps and offers the two actions. Drawn in place of the feed's empty note, only while the
// Reader has no list and the Studio is not configured.
import type { ConnectionReport } from "../github/connection";
import { isNotConfigured } from "../app/readerMessages";
import type { FollowHost } from "./readerFollow";

export const CONNECT_TITLE = "Connect your Studio";
export const CONNECT_INTRO = "Blyg reads the blygs you follow through your own Studio. Four steps, once per device.";
export const CONNECT_READER_STEPS: readonly string[] = [
  "Enter your Studio's address in Settings → Blyg → Studio.",
  "In your Studio open More → Client access and create a token with every permission ticked.",
  "Save the token in Settings → Keychain, then pick it under Studio token.",
  "Come back here and tap Check connection.",
];
export const CONNECT_NOTE = "A token lasts 30 days. Do the same on each device.";

export interface ConnectDeps {
  /** Tests the saved Studio settings; absent where the host cannot. */
  check?: () => Promise<ConnectionReport>;
  /** Opens this plugin's tab of Obsidian's settings; absent where the host cannot. */
  openSettings?: () => void;
  /** Reads the list again (called after a connection check that passed). */
  again: () => void;
}

/** What the check said, one line each, as plain words. */
export const reportText = (r: ConnectionReport): string => r.lines.map((l) => l.text).join(" ");

export function drawConnectCard(col: HTMLElement, deps: ConnectDeps): void {
  const card = col.createDiv({ cls: "blyg-reader-connect" });
  card.createEl("h2", { cls: "blyg-reader-connect-title", text: CONNECT_TITLE });
  card.createEl("p", { cls: "blyg-reader-connect-intro", text: CONNECT_INTRO });
  const list = card.createEl("ol", { cls: "blyg-reader-connect-steps" });
  for (const step of CONNECT_READER_STEPS) list.createEl("li", { text: step });
  card.createEl("p", { cls: "blyg-reader-connect-note", text: CONNECT_NOTE });
  const result = card.createDiv({ cls: "blyg-reader-connect-result", attr: { role: "status" } });
  const actions = card.createDiv({ cls: "blyg-reader-connect-actions" });
  if (deps.check) {
    const check = deps.check;
    const btn = actions.createEl("button", { cls: "mod-cta blyg-reader-btn blyg-reader-connect-check", text: "Check connection" });
    btn.addEventListener("click", () => {
      btn.disabled = true;
      result.setText("Checking…");
      void check()
        .then((report) => {
          if (report.ok) deps.again();
          else result.setText(reportText(report));
        })
        .catch(() => result.setText("The Studio could not be reached."))
        .finally(() => void (btn.disabled = false));
    });
  }
  if (deps.openSettings) {
    const open = deps.openSettings;
    const btn = actions.createEl("button", { cls: "blyg-reader-btn blyg-reader-connect-settings", text: "Open plugin settings" });
    btn.addEventListener("click", () => open());
  }
}

/** The card's options while the reader's status says no Studio is connected, else undefined (the feed's ordinary start). */
export function connectFor(status: string, host: Pick<FollowHost, "checkConnection" | "openSettings">, again: () => void): ConnectDeps | undefined {
  if (!isNotConfigured(status)) return undefined;
  const { checkConnection, openSettings } = host;
  return { again, ...(checkConnection ? { check: () => checkConnection.call(host) } : {}), ...(openSettings ? { openSettings: () => openSettings.call(host) } : {}) };
}
