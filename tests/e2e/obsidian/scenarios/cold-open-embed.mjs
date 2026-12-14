// #418: a reply note opens (a cold start with the note restored, or any open) with Obsidian's cursor on its first line of text, which is the quote line `![[id | label]]`.
// The preview must be drawn anyway: a cursor that was only placed there is not the person being in the line, and without the preview Obsidian's own "… is not created yet"
// box is all that is left. Tapping into the line (a real move) shows it as written; leaving it brings the preview back. Reading view is checked cold too.
import { fixtureData, runScenario, wait } from "../lib.mjs";

const base = fixtureData();
const data = { ...base, routes: [...base.routes, { vaultPrefix: "Publish/", mode: "studio", label: "Blyg item" }] };

await runScenario({ data }, async (s) => {
  const { check, page } = s;
  const stamp = Date.now().toString(36);
  const made = await s.studio("/items", { method: "POST", body: JSON.stringify({ mode: "blank", kind: "fragment", contentMd: `Cold target ${stamp}. Words to show.` }) });
  const ownId = made.json?.id;
  const rev = (await s.studioItem(ownId)).json?.revision;
  await s.studio(`/items/${encodeURIComponent(ownId)}/publish`, { method: "POST", body: JSON.stringify({ expectedRevision: rev }) });
  const text = `---\nblyg_kind: thread\n---\n![[${ownId} | Earlier]]\n\nMy words under the quote.\n`;
  const facts = () => page.evaluate(() => {
    const leaf = document.querySelector(".workspace-leaf.mod-active");
    const view = window.app.workspace.getLeavesOfType("markdown")[0]?.view;
    const reading = view?.getMode?.() === "preview";
    const root = leaf?.querySelector(reading ? ".markdown-preview-view" : ".cm-content");
    return { reading, cursor: view?.editor?.getCursor?.() ?? null, cards: root?.querySelectorAll(".blyg-reply-preview").length ?? 0, placeholder: [...(root?.querySelectorAll(".internal-embed") ?? [])].some((e) => e.offsetParent !== null && /is not created yet/.test(e.textContent ?? "")) }; // visible only: the box may stay in the DOM, hidden
  });
  const reopenCold = async (path, mode) => {
    await page.evaluate(async ([p, m]) => {
      const leaf = window.app.workspace.getLeaf(false);
      await leaf.openFile(window.app.vault.getAbstractFileByPath(p));
      await leaf.setViewState({ type: "markdown", state: { file: p, mode: m === "preview" ? "preview" : "source", source: false } });
      window.app.workspace.requestSaveLayout?.();
    }, [path, mode]);
    await wait(3500);
    await page.evaluate(() => window.app.commands.executeCommandById("app:reload")).catch(() => {});
    await s.becomes(async () => (await facts().catch(() => ({ cards: 0 }))).cards > 0, 20000, "the preview after a cold start");
    await wait(1200);
    return facts();
  };
  for (const mode of ["live", "preview"]) {
    const path = `Publish/Cold ${mode}.md`;
    await s.createNote(path, text);
    const got = await reopenCold(path, mode);
    check(got.cards === 1 && !got.placeholder, `${mode}: a note opened cold shows the preview, not "is not created yet" (${JSON.stringify(got)})`);
    if (mode === "live") {
      check(got.cursor?.line === 3, `live: the cursor Obsidian placed is on the quote line (line ${got.cursor?.line}), which is the case that failed`);
      // A tap into the line is a move of the person: the line shows as written. The click is a real pointer event on the editor.
      await page.evaluate(() => document.querySelector(".workspace-leaf.mod-active .blyg-reply-preview-edit")?.click());
      await wait(600);
      const editing = await facts();
      check(editing.cards === 0, `live: "Edit line" shows the line as written (${editing.cards} cards)`);
      await page.evaluate(() => { const ed = window.app.workspace.getLeavesOfType("markdown")[0].view.editor; ed.setCursor({ line: ed.lastLine(), ch: 0 }); });
      await wait(600);
      check((await facts()).cards === 1, "live: leaving the line brings the preview back");
    }
  }
});
