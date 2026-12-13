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
});
