// Characterization of making a new note (app/newItemFile.ts), pinned as it behaved inside main.ts.
import { describe, expect, it } from "vitest";
import { createNewItemFile, type NewItemVault } from "../../src/app/newItemFile";
import { NEW_THREAD_TEXT } from "../../src/app/threadCommands";
import { TM } from "../../src/app/threadMessages";
import type { Route } from "../../src/settings/schema";

type F = { path: string; extension: string; text: string };
const route = (vaultPrefix: string, mode: Route["mode"] = "studio"): Route => ({ vaultPrefix, mode, label: vaultPrefix });
const NOW = new Date(2026, 9, 10, 9, 30, 0); // 2026-10-10 09:30 local

function setup(o: { routes?: Route[]; templates?: { fragment: string; thread: string }; active?: string | null; files?: F[]; folders?: string[]; failCreate?: boolean; failRead?: boolean } = {}) {
  const files = new Map<string, F>((o.files ?? []).map((f) => [f.path, f]));
  const folders = new Set(o.folders ?? []);
  const notices: Array<[string, number]> = [];
  const warnings: string[] = [];
  const created: string[] = [];
  const vault: NewItemVault<F> = {
    exists: (p) => files.has(p) || folders.has(p),
    folderExists: (p) => folders.has(p),
    createFolder: async (p) => void folders.add(p),
    create: async (p, text) => {
      if (o.failCreate) throw new Error("disk full");
      const f = { path: p, extension: "md", text };
      files.set(p, f);
      created.push(p);
      return f;
    },
    findTemplate: (p) => files.get(p) ?? null,
    read: async (f) => {
      if (o.failRead) throw new Error("nope");
      return f.text;
    },
  };
  const made = createNewItemFile<F>({
    vault,
    routes: () => o.routes ?? [route("Blyg/")],
    templates: () => o.templates ?? { fragment: "", thread: "" },
    activePath: () => o.active ?? null,
    now: () => NOW,
    clock: () => ({ date: () => "DATE", time: () => "TIME" }),
    notify: (t, ms) => notices.push([t, ms]),
    warn: (l) => warnings.push(l),
  });
  return { ...made, files, folders, notices, warnings, created };
}

describe("makeFile", () => {
  it("makes a fragment note named by the time, in the first usable Blyg folder, with no text", async () => {
    const t = setup();
    const f = await t.makeFile("fragment", "");
    expect(f?.path).toBe("Blyg/Fragment 2026-10-10 0930.md");
    expect(f?.text).toBe("");
    expect(t.notices).toEqual([]);
  });
  it("a thread starts with its property, then the body", async () => {
    const t = setup();
    const f = await t.makeFile("thread", "> a quote\n\n");
    expect(f?.text).toBe(`${NEW_THREAD_TEXT}> a quote\n\n`);
    expect(f?.path).toBe("Blyg/Thread 2026-10-10 0930.md");
  });
  it("takes the next free name when the first is taken", async () => {
    const t = setup({ files: [{ path: "Blyg/Fragment 2026-10-10 0930.md", extension: "md", text: "" }] });
    expect((await t.makeFile("fragment", ""))?.path).toBe("Blyg/Fragment 2026-10-10 0930 2.md");
  });
  it("prefers the active note's own route, and creates a missing folder", async () => {
    const t = setup({ routes: [route("One/"), route("Two/")], active: "Two/note.md" });
    expect((await t.makeFile("fragment", ""))?.path).toBe("Two/Fragment 2026-10-10 0930.md");
    expect(t.folders.has("Two")).toBe(true);
  });
  it("says so when no folder can take it, and makes nothing", async () => {
    const t = setup({ routes: [route("Plain/", "plain")] });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.notices).toEqual([[TM.noBlygFolder, 8000]]);
    expect(t.created).toEqual([]);
  });
  it("a failing create is logged and said, not thrown", async () => {
    const t = setup({ failCreate: true });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.warnings[0]).toContain("creating a note failed: disk full");
    expect(t.notices).toEqual([[TM.createFailed, 8000]]);
  });
});

describe("templates", () => {
  const tpl = (text: string): F => ({ path: "Templates/Frag.md", extension: "md", text });
  it("fills the template's placeholders and puts the body after it", async () => {
    const t = setup({ templates: { fragment: "Templates/Frag", thread: "" }, files: [tpl("# {{title}} {{date}}\n")] });
    const f = await t.makeFile("fragment", "Moved.\n");
    expect(f?.text).toBe("# Fragment 2026-10-10 0930 DATE\n\nMoved.\n");
  });
  it("a template that is not found stops the note, with a notice", async () => {
    const t = setup({ templates: { fragment: "Templates/Gone", thread: "" } });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.notices).toEqual([[TM.templateMissing("Templates/Gone"), 10000]]);
    expect(t.created).toEqual([]);
  });
  it("a template that is not a Markdown note counts as missing", async () => {
    const t = setup({ templates: { fragment: "Templates/Frag", thread: "" }, files: [{ path: "Templates/Frag.md", extension: "txt", text: "" }] });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.notices[0]?.[0]).toBe(TM.templateMissing("Templates/Frag"));
  });
  it("an unreadable template is logged and said", async () => {
    const t = setup({ templates: { fragment: "Templates/Frag", thread: "" }, files: [tpl("x")], failRead: true });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.warnings[0]).toContain("reading the template failed: nope");
    expect(t.notices).toEqual([[TM.templateUnreadable("Templates/Frag"), 10000]]);
  });
  it("a template with a problem (an unclosed property block) names it and makes nothing", async () => {
    const t = setup({ templates: { fragment: "Templates/Frag", thread: "" }, files: [tpl("---\ntitle: x\n")] });
    expect(await t.makeFile("fragment", "")).toBeNull();
    expect(t.notices).toEqual([[TM.templateUnclosed("Templates/Frag"), 10000]]);
  });
  it("readTemplate gives { text: null } when no template is set, without touching the vault", async () => {
    const t = setup();
    expect(await t.readTemplate("fragment", "T", NOW)).toEqual({ text: null });
  });
});
