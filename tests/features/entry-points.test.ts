// Enforcer: a command, ribbon icon, view, editor extension or protocol handler may be registered only in a registered feature's module (features/registry.ts
// `modules`) or on the explicit core allowlist (CORE_ENTRIES, by count, so a new core entry is a deliberate edit). Also checks the gate itself.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CORE_ENTRIES, FEATURES, createFeatures } from "../../src/features/registry";

vi.mock("obsidian", () => ({ EditorSuggest: class {}, FuzzySuggestModal: class { setPlaceholder() {} }, SuggestModal: class { setPlaceholder() {} }, Modal: class {}, Notice: class {}, setIcon: () => {}, ItemView: class {}, TFile: class {}, MarkdownView: class {}, moment: () => ({ format: () => "" }), parseYaml: () => ({}), stringifyYaml: () => "", normalizePath: (p: string) => p }));
import { registerFeatureEntries } from "../../src/features/register";

const CALLS = ["addCommand", "addRibbonIcon", "registerView", "registerEditorExtension", "registerEditorSuggest", "registerObsidianProtocolHandler"];
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith(".ts") ? [join(dir, n)] : []));
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

describe("every entry point belongs to a feature or to the core", () => {
  const found: Record<string, Record<string, number>> = {};
  for (const file of walk("src")) {
    const text = strip(readFileSync(file, "utf8"));
    for (const call of CALLS) {
      const n = (text.match(new RegExp(`\\b${call}\\s*\\(`, "g")) ?? []).length;
      if (n > 0) (found[file] ??= {})[call] = n;
    }
  }
  const featureModules = new Set(FEATURES.flatMap((f) => f.modules));
  it("finds no registration outside a feature module or the core allowlist", () => {
    const stray = Object.entries(found).filter(([file]) => !featureModules.has(file) && !(file in CORE_ENTRIES));
    expect(stray.map(([f]) => f)).toEqual([]);
  });
  it("finds the core files with exactly the allowed counts", () => {
    for (const [file, counts] of Object.entries(CORE_ENTRIES)) expect(found[file]).toEqual(counts);
  });
  it("names modules that exist and register something", () => {
    for (const m of featureModules) expect(found[m], m).toBeDefined();
  });
});

const fakePlugin = (id: string) => {
  const calls: string[] = [];
  const p = {
    manifest: { id },
    app: { workspace: { onLayoutReady: () => {}, on: () => ({}) }, vault: { on: () => ({}), adapter: {}, configDir: ".obsidian" } },
    addCommand: (c: { id: string }) => calls.push(`cmd:${c.id}`),
    addRibbonIcon: (_i: string, t: string) => calls.push(`ribbon:${t}`),
    registerView: (t: string) => calls.push(`view:${t}`),
    registerEditorExtension: () => calls.push("editor-extension"),
    registerEditorSuggest: () => calls.push("editor-suggest"),
    registerMarkdownPostProcessor: () => calls.push("post-processor"),
    registerEvent: () => {},
    register: () => {},
    registerDomEvent: () => {},
  };
  return { calls, p: p as never };
};
const deps = { digest: { font: () => "default" as const, time: () => "07:00", readList: async () => null, mode: { get: () => "feed" as const, set: () => {} }, ai: { settings: () => ({}) as never, keychain: {} as never, transport: {} as never } }, share: { settings: () => ({}) as never, build: () => ({}) as never, openReader: async () => {} }, contrast: () => "normal" as const, save: async () => {} };

describe("registerFeatureEntries", () => {
  const DAILY = ["cmd:open-daily", "ribbon:Open Blyg Daily", "cmd:show-digest-sent"];
  const DAILY_ALL = [...DAILY, "cmd:clear-digest-requests", "cmd:refresh-daily", "cmd:write-digest", "cmd:resort-digest", "view:blyg-daily", "cmd:restore-version", "editor-suggest"];
  it("release 1.1.0: the release build registers the promoted Daily (with its AI layer) and nothing experimental or dev by default", () => {
    const { calls, p } = fakePlugin("blyg");
    registerFeatureEntries(p, createFeatures(() => ({}), "blyg"), deps);
    expect(calls).toEqual(expect.arrayContaining(DAILY));
    for (const absent of ["cmd:open-address-from-clipboard", "cmd:send-passage-to-note", "cmd:dev-author-look", "cmd:dev-draw-synthetic-posts"]) expect(calls).not.toContain(absent);
    expect([...calls].sort()).toEqual([...DAILY_ALL].sort());
  });
  it("registers everything in the dev build by default", () => {
    const { calls, p } = fakePlugin("blyg-dev");
    registerFeatureEntries(p, createFeatures(() => ({}), "blyg-dev"), deps);
    expect(calls).toEqual(expect.arrayContaining(["cmd:open-daily", "cmd:show-digest-sent", "ribbon:Open Blyg Daily", "cmd:open-address-from-clipboard", "cmd:send-passage-to-note", "cmd:dev-author-look", "cmd:dev-draw-synthetic-posts"]));
  });
  it("leaves out an experimental feature that is switched off; a stable one cannot be switched off", () => {
    const { calls, p } = fakePlugin("blyg-dev");
    registerFeatureEntries(p, createFeatures(() => ({ "digest-ai": false, daily: false, "share-open": false }), "blyg-dev"), deps);
    expect(calls).toEqual(expect.arrayContaining(DAILY));
    expect(calls).not.toContain("cmd:open-address-from-clipboard");
    expect(calls).toContain("cmd:dev-author-look");
  });
  it("turns the release build's experimental features on with the user's switch", () => {
    const { calls, p } = fakePlugin("blyg");
    registerFeatureEntries(p, createFeatures(() => ({ "share-open": true }), "blyg"), deps);
    expect(calls).toContain("cmd:open-address-from-clipboard");
    expect(calls).not.toContain("cmd:send-passage-to-note");
  });
  it("AI-generated blocks: absent in the release build, present in the dev build, on with the user's switch", () => {
    const TK = ["cmd:tk-mark-selection", "cmd:tk-paste-marked", "cmd:tk-change-model", "cmd:tk-remove-mark"];
    const rel = fakePlugin("blyg");
    registerFeatureEntries(rel.p, createFeatures(() => ({}), "blyg"), deps);
    for (const c of [...TK, "editor-extension", "post-processor"]) expect(rel.calls).not.toContain(c);
    const dev = fakePlugin("blyg-dev");
    registerFeatureEntries(dev.p, createFeatures(() => ({}), "blyg-dev"), deps);
    expect(dev.calls).toEqual(expect.arrayContaining([...TK, "editor-extension", "post-processor"]));
    const on = fakePlugin("blyg");
    registerFeatureEntries(on.p, createFeatures(() => ({ tk: true }), "blyg"), deps);
    expect(on.calls).toEqual(expect.arrayContaining(TK));
    const off = fakePlugin("blyg-dev");
    registerFeatureEntries(off.p, createFeatures(() => ({ tk: false }), "blyg-dev"), deps);
    for (const c of [...TK, "editor-extension", "post-processor"]) expect(off.calls).not.toContain(c);
  });
});
