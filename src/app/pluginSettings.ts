// Open Obsidian's settings window on this plugin's tab (#192). `app.setting` is an internal handle: when it is absent nothing happens (the entry is then not offered).
// On a phone the window can still be opening when the tab is asked for, so the first `openTabById` leaves the main settings screen showing; the tab is therefore asked for again
// (twice, a little later) while the plugin's tab is not the active one. Obsidian's own `activeTab` says which tab shows; without it the asks are simply repeated.
import type { App } from "obsidian";

interface SettingHandle {
  open(): void;
  openTabById(id: string): void;
  activeTab?: { id?: string; containerEl?: HTMLElement } | null;
}

const RETRY_MS = [120, 450];

/** Scroll the plugin's tab to the section whose heading says `section` (best effort: a heading that is not found leaves the tab where it opened). */
function scrollToSection(setting: SettingHandle, section: string): void {
  const root = setting.activeTab?.containerEl;
  if (!root) return;
  const heads = Array.from(root.querySelectorAll<HTMLElement>(".setting-item-heading, .setting-group-heading, h1, h2, h3, h4"));
  heads.find((h) => (h.textContent ?? "").trim() === section)?.scrollIntoView({ block: "start" });
}

/** `section`: the heading of the tab's section to bring into view (#449, #450: the Daily's and the Feed's menus open their own part of the settings). */
export function openPluginSettings(app: App, id: string, later: (fn: () => void, ms: number) => void = (fn, ms) => void window.setTimeout(fn, ms), section?: string): void {
  const setting = (app as unknown as { setting?: SettingHandle }).setting;
  if (!setting) return;
  setting.open();
  setting.openTabById(id);
  if (section) scrollToSection(setting, section);
  for (const ms of RETRY_MS) {
    later(() => {
      if (setting.activeTab?.id !== id) setting.openTabById(id);
      if (section) scrollToSection(setting, section);
    }, ms);
  }
}
