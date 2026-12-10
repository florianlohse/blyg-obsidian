import { describe, expect, it } from "vitest";
import { isValidModelToken } from "../../src/core/tk";
import { addCustomModel, cleanTkSettings, defaultTkSettings, DEFAULT_TK_MODELS, pickerModels, removeCustomModel, setModelEnabled, TK_CATALOG } from "../../src/core/tkModels";

describe("catalog", () => {
  it("every id is a valid model token and ids are unique", () => {
    for (const m of TK_CATALOG) expect(isValidModelToken(m.id), m.id).toBe(true);
    expect(new Set(TK_CATALOG.map((m) => m.id)).size).toBe(TK_CATALOG.length);
  });
  it("the defaults are in the catalog: three Claude, one Gemini, one ChatGPT", () => {
    const fam = DEFAULT_TK_MODELS.map((id) => TK_CATALOG.find((m) => m.id === id)?.family);
    expect(fam).toEqual(["claude", "claude", "claude", "gemini", "openai"]);
  });
  it("offers NotebookLM and ChatGPT", () => {
    const ids = TK_CATALOG.map((m) => m.id);
    expect(ids).toContain("notebooklm");
    expect(ids).toContain("chatgpt");
  });
});

describe("cleanTkSettings", () => {
  it("a missing or odd value is the default", () => {
    for (const raw of [undefined, null, 5, "x", []]) expect(cleanTkSettings(raw)).toEqual(defaultTkSettings());
  });
  it("keeps good ids in order and drops bad, duplicate and unknown ones", () => {
    const out = cleanTkSettings({ models: ["gpt-6.2-sol", "bad id", "gpt-6.2-sol", "nope", "mine-1", 7], custom: ["mine-1", "a=b", "claude-opus-5-5", "mine-1"] });
    expect(out).toEqual({ models: ["gpt-6.2-sol", "mine-1"], custom: ["mine-1"] });
  });
  it("last survives only when known", () => {
    expect(cleanTkSettings({ models: ["chatgpt"], custom: [], last: "chatgpt" }).last).toBe("chatgpt");
    expect(cleanTkSettings({ models: ["chatgpt"], custom: [], last: "zzz" }).last).toBeUndefined();
  });
  it("an empty list stays empty (the person switched everything off)", () => {
    expect(cleanTkSettings({ models: [], custom: [] }).models).toEqual([]);
  });
});

describe("editing", () => {
  it("toggles a catalog model", () => {
    const t = setModelEnabled(defaultTkSettings(), "notebooklm", true);
    expect(t.models.at(-1)).toBe("notebooklm");
    expect(setModelEnabled(t, "notebooklm", false).models).not.toContain("notebooklm");
  });
  it("adds a custom id, validated, and shows it", () => {
    const r = addCustomModel(defaultTkSettings(), " my-model.v2 ");
    expect(r.ok && r.tk.custom).toEqual(["my-model.v2"]);
    expect(r.ok && r.tk.models.at(-1)).toBe("my-model.v2");
    expect(addCustomModel(defaultTkSettings(), "a b")).toMatchObject({ ok: false });
    expect(addCustomModel(defaultTkSettings(), "")).toMatchObject({ ok: false });
  });
  it("a catalog id typed again is only switched on, never duplicated as custom", () => {
    const r = addCustomModel({ models: [], custom: [] }, "chatgpt");
    expect(r.ok && r.tk).toEqual({ models: ["chatgpt"], custom: [] });
  });
  it("removes a custom id everywhere", () => {
    const r = addCustomModel({ models: [], custom: [], last: "x" }, "mine");
    if (!r.ok) throw new Error("add");
    expect(removeCustomModel({ ...r.tk, last: "mine" }, "mine")).toEqual({ models: [], custom: [] });
  });
});

describe("pickerModels", () => {
  it("lists enabled models in settings order, the last used first, with labels", () => {
    const list = pickerModels({ models: ["claude-opus-5-5", "chatgpt", "mine"], custom: ["mine"], last: "chatgpt" });
    expect(list.map((m) => m.id)).toEqual(["chatgpt", "claude-opus-5-5", "mine"]);
    expect(list[1]?.label).toBe("Claude Opus 5.5");
    expect(list[2]).toEqual({ id: "mine", label: "mine", family: "other" });
  });
  it("a last model that is switched off is not shown", () => {
    expect(pickerModels({ models: ["chatgpt"], custom: [], last: "gpt-6.2-sol" }).map((m) => m.id)).toEqual(["chatgpt"]);
  });
});
