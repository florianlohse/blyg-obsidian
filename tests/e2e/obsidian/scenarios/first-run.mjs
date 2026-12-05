// First run in real Obsidian (Hub #241, option A): with no Studio connected and nothing saved, the Reader shows the "Connect your Studio" card, not a bare line:
// the title, the four steps and the two buttons, all inside the pane at phone width; "Check connection" says why it fails (there is no address) and "Open plugin settings"
// opens Obsidian's settings. The card's logic is pinned in tests/reader-connect.test.ts; this is the real look. Chromium emulation of Obsidian's mobile UI, not iOS.
//   STUDIO_E2E_URL=… STUDIO_E2E_TOKEN=… node tests/e2e/obsidian/scenarios/first-run.mjs
import { fixtureData, runScenario, wait } from "../lib.mjs";

const data = fixtureData();
data.studio.baseUrl = ""; // no Studio
data.studio.tokenSecretName = "";

await runScenario({ data }, async (s) => {
  const { check } = s;
  const page = s.page;
  await s.phone(); // 393 px wide, Obsidian's mobile UI
  await page.evaluate(() => window.app.commands.executeCommandById("blyg:open-reader"));
  await page.waitForSelector(".blyg-reader-connect", { timeout: 30000 });

  const card = await page.evaluate(() => {
    const q = (sel) => document.querySelector(sel);
    const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; };
    const pane = q(".blyg-reader-connect").closest(".blyg-reader") ?? q(".blyg-reader-connect").parentElement;
    return {
      title: q(".blyg-reader-connect-title")?.textContent,
      steps: [...document.querySelectorAll(".blyg-reader-connect-steps li")].map((e) => e.textContent),
      check: q(".blyg-reader-connect-check")?.textContent,
      settings: q(".blyg-reader-connect-settings")?.textContent,
      checkRect: q(".blyg-reader-connect-check") ? rect(q(".blyg-reader-connect-check")) : null,
      paneRect: rect(pane),
      note: !!q(".blyg-reader-note"),
    };
  });
  check(card.title === "Connect your Studio", "the card has its title");
  check(card.steps.length === 4, "the card tells four steps");
  check(card.check === "Check connection" && card.settings === "Open plugin settings", "both buttons are there");
  check(!card.note, "the bare empty note is not drawn next to the card");
  check(card.checkRect !== null && card.checkRect.l >= card.paneRect.l - 1 && card.checkRect.r <= card.paneRect.r + 1, "the Check connection button sits inside the pane");
  check(card.checkRect !== null && card.checkRect.h >= 40, "the button is a tappable height");

  await page.click(".blyg-reader-connect-check");
  await page.waitForFunction(() => { const t = document.querySelector(".blyg-reader-connect-result")?.textContent ?? ""; return t !== "" && t !== "Checking…"; }, undefined, { timeout: 30000 });
  const said = await page.evaluate(() => document.querySelector(".blyg-reader-connect-result")?.textContent ?? "");
  check(said.length > 0 && !/^Checking/.test(said), `Check connection says why it did not pass: ${said.slice(0, 80)}`);
  check(await page.evaluate(() => !!document.querySelector(".blyg-reader-connect")), "the card stays while the connection is not good");

  await page.click(".blyg-reader-connect-settings");
  await wait(800);
  check(await page.evaluate(() => !!document.querySelector(".modal-container .vertical-tab-content, .modal.mod-settings")), "Open plugin settings opens Obsidian's settings");
});
