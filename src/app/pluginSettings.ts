// Open Obsidian's settings window on this plugin's tab (#192). `app.setting` is an internal handle: when it is absent nothing happens (the entry is then not offered).
// On a phone the window can still be opening when the tab is asked for, so the first `openTabById` leaves the main settings screen showing; the tab is therefore asked for again
// (twice, a little later) while the plugin's tab is not the active one. Obsidian's own `activeTab` says which tab shows; without it the asks are simply repeated.
import type { App } from "obsidian";

interface SettingHandle {
  open(): void;
  openTabById(id: string): void;
  activeTab?: { id?: string } | null;
}

const RETRY_MS = [120, 450];

/** Scroll the open settings tab to the group whose heading reads `heading` (#450, #449). Nothing happens when no such heading is found. */
function showHeading(heading: string): void {
  const doc = activeDocument;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('.vertical-tab-content [class*="heading"], .vertical-tab-content h2, .vertical-tab-content h3, .vertical-tab-content h4'))) {
    if ((el.textContent ?? "").trim() === heading) return el.scrollIntoView({ block: "start" });
  }
}

export function openPluginSettings(app: App, id: string, later: (fn: () => void, ms: number) => void = (fn, ms) => void window.setTimeout(fn, ms), heading?: string): void {
  const setting = (app as unknown as { setting?: SettingHandle }).setting;
  if (!setting) return;
  setting.open();
  setting.openTabById(id);
  for (const ms of RETRY_MS) {
    later(() => {
      if (setting.activeTab?.id !== id) setting.openTabById(id);
    }, ms);
  }
  if (heading !== undefined) later(() => showHeading(heading), RETRY_MS[RETRY_MS.length - 1]! + 150);
}
