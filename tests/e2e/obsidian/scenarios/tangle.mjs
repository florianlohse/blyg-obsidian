// #215: reference tangling (new-item spans `![[+ …]]` and placeholders `[[+ …]]`) in real Obsidian, desktop and phone layout, on a NORMAL Studio folder.
// What it covers: the confirmation window (count and rows), confirming (the Studio's new items, the note rewritten to ids, nothing left to tangle), cancelling
// (nothing sent, the note unchanged, no id stamped), and a refusal before any request (more than the Studio's limit of new items; nothing is sent).
//
//   STUDIO_E2E_URL=… STUDIO_E2E_TOKEN=… node tests/e2e/obsidian/scenarios/tangle.mjs
import { fixtureData, runScenario } from "../lib.mjs";

const base = fixtureData();
const data = { ...base, routes: [...base.routes, { vaultPrefix: "Publish/", mode: "studio", label: "Blyg item" }] };

data.features = { tangle: true }; // an experimental feature: off in the release build, so the scenario switches it on

await runScenario({ data }, async (s) => {
  const { check } = s;
  const stamp = Date.now().toString(36);

  // Tangling needs API contract 6 (Studio 0.63 and later). The pinned CI Studio (the oldest the plugin speaks) does not have it: then nothing is asserted here, as in tests/e2e/tangle.e2e.test.ts.
  const caps = await s.studio("/capabilities");
  const major = Number(String(caps.json?.contractVersion ?? "0").split(".")[0]);
  if (!(major >= 6)) {
    console.log(`tangle: this Studio speaks contract ${caps.json?.contractVersion ?? "?"}; tangling needs 6. Not asserted.`);
    return;
  }
  const thread = (extra) => `---\nblyg_kind: thread\n---\n${extra}`;

  async function round(layout) {
    const tag = layout === "desktop" ? "desktop" : "phone";

    // 1. confirm: two new items (a span and a placeholder), then the thread
    const ok = `Publish/Tangle ok ${tag}.md`;
    await s.createNote(ok, thread(`Intro ${stamp} ${tag}.\n\n![[+ A passage ${stamp} ${tag} that becomes an item of its own with an address of its own]]\n\nAnd about [[+ an idea ${stamp} ${tag}]] later.\n`));
    check(await s.openNote(ok), `${layout}: the panel follows the note`);
    check(await s.clickPanel("Publish…"), `${layout}: the panel offers “Publish…”`);
    check(await s.waitModal("Publish 2 new items, then the thread?"), `${layout}: the window names the count: “Publish 2 new items, then the thread?”`);
    const sheet = await s.modalText();
    check(sheet.includes("New items (2 of at most 10)") && sheet.includes("then this thread, published last"), `${layout}: the window lists the new items and the thread last`);
    await s.clearNotices();
    await s.clickModal("Publish 2 items and the thread");
    check(Boolean(await s.waitNotice(/Published to the Studio/)), `${layout}: the notice says it was published`);
    const id = await s.stamped(ok);
    check(Boolean(id), `${layout}: the note is stamped with blyg_id (${id || "none"})`);
    const after = await s.readNote(ok);
    check(!after.includes("![[+") && !after.includes("[[+"), `${layout}: the note no longer holds spans or placeholders (so the next publish makes nothing twice)`);
    const ids = [...after.matchAll(/\[\[([0-9a-hjkmnp-tv-z]{26})(?: \|[^\]]*)?\]\]/g)].map((m) => m[1]);
    check(ids.length === 2, `${layout}: the note now refers to two ids (${ids.length})`);
    for (const made of ids) {
      const got = await s.studioItem(made);
      check(got.status === 200 && got.json?.status === "public", `${layout}: new item ${String(made).slice(0, 6)}… is public in the Studio (HTTP ${got.status})`);
    }
    const thr = id ? await s.studioItem(id) : { status: 0, json: null };
    check(thr.status === 200 && thr.json?.status === "public", `${layout}: the thread is public (HTTP ${thr.status})`);

    // 2. cancel: nothing sent, note unchanged
    const no = `Publish/Tangle cancel ${tag}.md`;
    const original = thread(`Cancel ${stamp} ${tag}.\n\n![[+ A passage to cancel ${stamp} ${tag}, long enough to count as one]]\n`);
    await s.createNote(no, original);
    check(await s.openNote(no), `${layout}: the panel follows the second note`);
    check(await s.clickPanel("Publish…"), `${layout}: Publish… on the second note`);
    check(await s.waitModal("Publish 1 new item, then the thread?"), `${layout}: the window names one new item`);
    await s.clickModal("Cancel");
    check(Boolean(await s.modalClosed()), `${layout}: Cancel closes the window`);
    const kept = await s.readNote(no);
    check(kept.includes("![[+") && !kept.includes("blyg_id"), `${layout}: cancelling leaves the note as it was, without an id`);

    // 3. refused before any request: more new items than the Studio allows (the panel says so and offers no Publish)
    const many = `Publish/Tangle many ${tag}.md`;
    await s.createNote(many, thread(Array.from({ length: 11 }, (_, i) => `Idea [[+ placeholder ${i} ${stamp} ${tag}]]`).join("\n\n") + "\n"));
    check(await s.openNote(many), `${layout}: the panel follows the third note`);
    const refused = await s.becomes(async () => /11 new items/.test(await s.panelText()) && /at most 10/.test(await s.panelText()), 15000, "the panel's refusal");
    check(Boolean(refused), `${layout}: the panel says the text makes 11 new items, at most 10 allowed`);
    check((await s.panelButtons()).some((b) => b.text === "Publish…" && b.disabled), `${layout}: ... and its Publish… button is disabled`);
    check(!(await s.modalOpen()), `${layout}: ... and no window is open`);
    check(!(await s.readNote(many)).includes("blyg_id"), `${layout}: ... and nothing is stamped`);
  }

  await round("desktop");
  await s.phone();
  await round("phone layout");
});
