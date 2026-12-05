// Making a new note for a fragment or a thread: which Blyg folder it goes in, the template the settings name for its kind, a name that is not taken, the note itself.
// Moved out of main.ts unchanged in behaviour; every dependency is injected (the vault, the clock, the notices), so it is tested with a fake vault (tests/app/newItemFile.test.ts).
// Nothing is opened here and nothing is said except a failure.
import { expandTemplate, newItemText, templatePath, type ItemKind, type TemplateProblem } from "./itemTemplate";
import { newItemName } from "./threadCommands";
import { TM } from "./threadMessages";
import { newItemRoute } from "../core/routes";
import type { Route } from "../settings/schema";

/** What the vault must offer; `F` is a file of it (Obsidian's `TFile` in the plugin). */
export interface NewItemVault<F extends { extension: string }> {
  /** Anything at this exact path (file or folder), or null. */
  exists(path: string): boolean;
  folderExists(path: string): boolean;
  createFolder(path: string): Promise<unknown>;
  create(path: string, text: string): Promise<F>;
  /** A template note by path, else by link text (how Obsidian resolves `[[…]]`). */
  findTemplate(path: string): F | null;
  read(file: F): Promise<string>;
}

export interface NewItemFileDeps<F extends { extension: string }> {
  vault: NewItemVault<F>;
  routes: () => readonly Route[];
  templates: () => { fragment: string; thread: string };
  /** The path of the note being edited, or null. */
  activePath: () => string | null;
  now: () => Date;
  /** The moment.js formatter of one instant (templates' `{{date:…}}`, `{{time:…}}`). */
  clock: (now: Date) => { date: (format?: string) => string; time: (format?: string) => string };
  notify: (text: string, ms: number) => void;
  warn: (line: string) => void;
}

export interface NewItemFile<F extends { extension: string }> {
  /** The kind's template with its placeholders filled in: `{ text: null }` when none is set, `null` when one is set but cannot be used (the notice says why). */
  readTemplate(kind: ItemKind, title: string, now: Date): Promise<{ text: string | null } | null>;
  /** A new note in the active note's Blyg folder, else the first Studio folder, else the first Blyg folder; null (with a notice) when it cannot be made. */
  makeFile(kind: ItemKind, body: string): Promise<F | null>;
}

const problemNotice = (path: string, kind: ItemKind, problem: TemplateProblem): string => {
  if (problem.kind === "unclosed") return TM.templateUnclosed(path);
  if (problem.kind === "publish-property") return TM.templatePublishProperty(path, problem.key);
  return TM.templateWrongKind(path, problem.found, kind);
};

export function createNewItemFile<F extends { extension: string }>(deps: NewItemFileDeps<F>): NewItemFile<F> {
  const readTemplate: NewItemFile<F>["readTemplate"] = async (kind, title, now) => {
    const setting = deps.templates()[kind];
    const path = templatePath(setting);
    if (path === null) return { text: null };
    const file = deps.vault.findTemplate(path);
    if (!file || file.extension !== "md") {
      deps.notify(TM.templateMissing(setting), 10000);
      return null;
    }
    try {
      return { text: expandTemplate(await deps.vault.read(file), { title, ...deps.clock(now) }) };
    } catch (err) {
      deps.warn(`reading the template failed: ${err instanceof Error ? err.message : String(err)}`);
      deps.notify(TM.templateUnreadable(setting), 10000);
      return null;
    }
  };

  const makeFile: NewItemFile<F>["makeFile"] = async (kind, body) => {
    const route = newItemRoute(deps.routes(), deps.activePath());
    if (!route) {
      deps.notify(TM.noBlygFolder, 8000);
      return null;
    }
    const { vault } = deps;
    const folder = route.vaultPrefix.replace(/\/+$/, "");
    try {
      const now = deps.now();
      const name = newItemName(kind === "thread" ? "Thread" : "Fragment", now, (n) => vault.exists(`${route.vaultPrefix}${n}.md`));
      const template = await readTemplate(kind, name, now);
      if (template === null) return null;
      const composed = newItemText({ kind, template: template.text, body });
      if (!composed.ok) {
        deps.notify(problemNotice(deps.templates()[kind], kind, composed.problem), 10000);
        return null;
      }
      if (folder !== "" && !vault.folderExists(folder)) await vault.createFolder(folder);
      return await vault.create(`${route.vaultPrefix}${name}.md`, composed.text);
    } catch (err) {
      deps.warn(`creating a note failed: ${err instanceof Error ? err.message : String(err)}`);
      deps.notify(TM.createFailed, 8000);
      return null;
    }
  };

  return { readTemplate, makeFile };
}
