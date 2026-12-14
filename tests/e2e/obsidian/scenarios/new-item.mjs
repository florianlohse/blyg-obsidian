// #451: a new item must not begin with a blank line of the plugin's own. The ordinary commands ("New Blyg note", "New Blyg thread") and a template that is only properties are made in real
// Obsidian; the note's text and the editor's text after the person types are read back. Tests: tests/app/itemTemplate.test.ts, tests/app/newItemFile.test.ts.
import { fixtureData, runScenario, wait } from "../lib.mjs";

const base = fixtureData();
const data = { ...base, routes: [...base.routes, { vaultPrefix: "Publish/", mode: "studio", label: "Blyg item" }], templates: { fragment: "Templates/Props only", thread: "" } };

await runScenario({ data }, async (s) => {
  const { check, page } = s;
  await s.createNote("Templates/Props only.md", "---\ntags: [idea]\n---\n");
  const made = async (id) => {
    const before = await page.evaluate(() => window.app.vault.getMarkdownFiles().map((f) => f.path));
    await s.command(id);
    await wait(1500);
    const path = await page.evaluate((b) => window.app.vault.getMarkdownFiles().map((f) => f.path).find((p) => !b.includes(p)) ?? null, before);
    return path;
  };
  /** What a person typing at the cursor does: the editor of that note, at its cursor. */
  const type = (path, words) => page.evaluate(([p, w]) => { const ed = window.app.workspace.getLeavesOfType("markdown").find((l) => l.view.file?.path === p)?.view.editor; if (!ed) return false; ed.replaceSelection(w); return true; }, [path, words]);
  const bodyOf = (text) => text.replace(/^---\n[\s\S]*?\n---\n/, "");
  // 1. a fragment from a template that is only properties, then the person types
  const frag = await made("blyg:new-note");
  check(Boolean(frag), `a fragment is made (${frag})`);
  await type(frag, "First words.");
  await wait(3000);
  const fragText = await s.readNote(frag);
  check(/^---\ntags: \[idea\]\n---\nFirst words\./.test(fragText), `fragment from a properties-only template: the typed words follow the closing line, no empty first line (${JSON.stringify(fragText)})`);
  // 2. a thread with no template
  const thr = await made("blyg:new-thread");
  await type(thr, "Thread words.");
  await wait(3000);
  const thrText = await s.readNote(thr);
  check(/^---\nblyg_kind: thread\n---\nThread words\./.test(thrText), `new thread: the typed words follow the properties directly (${JSON.stringify(thrText)})`);
  check(!bodyOf(thrText).startsWith("\n") && !bodyOf(fragText).startsWith("\n"), "neither body begins with a blank line");
  // 3. a reply: the thread note starts with the quote, then the plugin writes the reply target into the properties (Obsidian's own front-matter writer)
  await s.createNote("Blyg/Reply probe.md", "---\nblyg_kind: thread\n---\n![[0000000000000000000000000z]]\n\n");
  await page.evaluate(async () => { const f = window.app.vault.getAbstractFileByPath("Blyg/Reply probe.md"); await window.app.fileManager.processFrontMatter(f, (fm) => { fm.blyg_stub_of = { origin: "https://example.com", id: "0000000000000000000000000z", version: 1 }; }); });
  const reply = await s.readNote("Blyg/Reply probe.md");
  check(/---\n!\[\[0000000000000000000000000z\]\]\n\n$/.test(reply), `a reply: the quote follows the closing line of the properties directly (${JSON.stringify(reply)})`);
});
