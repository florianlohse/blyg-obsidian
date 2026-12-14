import { describe, expect, it } from "vitest";
import { openPluginSettings } from "../../src/app/pluginSettings";

const fake = (activeAfterFirst: boolean) => {
  const calls: string[] = [];
  const setting = {
    activeTab: null as { id?: string } | null,
    open: () => void calls.push("open"),
    openTabById: (id: string) => {
      calls.push(`tab:${id}`);
      if (calls.filter((c) => c.startsWith("tab:")).length > 1 || activeAfterFirst) setting.activeTab = { id };
    },
  };
  return { calls, setting, app: { setting } as never };
};

describe("openPluginSettings (#192)", () => {
  it("opens the window, then the plugin's tab, and asks again when the tab did not take", () => {
    const f = fake(false);
    const timers: Array<() => void> = [];
    openPluginSettings(f.app, "blyg", (fn) => void timers.push(fn));
    expect(f.calls).toEqual(["open", "tab:blyg"]);
    timers.forEach((t) => t());
    expect(f.calls).toEqual(["open", "tab:blyg", "tab:blyg"]); // the second ask took, the third is skipped
  });
  it("does not ask again when the plugin's tab is showing", () => {
    const f = fake(true);
    const timers: Array<() => void> = [];
    openPluginSettings(f.app, "blyg", (fn) => void timers.push(fn));
    timers.forEach((t) => t());
    expect(f.calls).toEqual(["open", "tab:blyg"]);
  });
  it("does nothing without Obsidian's settings handle", () => {
    expect(() => openPluginSettings({} as never, "blyg", () => undefined)).not.toThrow();
  });
  it("scrolls the tab to a named section once it shows, and again on the retries (#449, #450)", () => {
    const scrolled: string[] = [];
    const head = (text: string) => ({ textContent: ` ${text} `, scrollIntoView: () => void scrolled.push(text) });
    const tab = { id: "blyg", containerEl: { querySelectorAll: () => [head("Studio"), head("Daily"), head("Reader")] } };
    const setting = { activeTab: null as unknown, open: () => undefined, openTabById: () => void (setting.activeTab = tab) };
    const timers: Array<() => void> = [];
    openPluginSettings({ setting } as never, "blyg", (fn) => void timers.push(fn), "Daily");
    timers.forEach((t) => t());
    expect(scrolled).toEqual(["Daily", "Daily", "Daily"]);
  });
  it("a section that is not found leaves the tab where it opened", () => {
    const setting = { activeTab: null as unknown, open: () => undefined, openTabById: () => void (setting.activeTab = { id: "blyg", containerEl: { querySelectorAll: () => [] } }) };
    expect(() => openPluginSettings({ setting } as never, "blyg", () => undefined, "Nope")).not.toThrow();
  });
});
