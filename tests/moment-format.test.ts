import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expandTemplate } from "../src/app/itemTemplate";

/**
 * `obsidian` has no code outside the app: stand it in with the same `moment` package Obsidian ships. That package is a dependency of the `obsidian` package, so it is installed
 * but not one of ours (the scanner flags a `moment` in package.json): it is resolved from where `obsidian` is installed.
 */
const fromObsidian = createRequire(createRequire(import.meta.url).resolve("obsidian/package.json"));
const realMoment = (): unknown => fromObsidian("moment");

async function clockWith(momentExport: unknown) {
  vi.resetModules();
  vi.doMock("obsidian", () => ({ moment: momentExport }));
  return (await import("../src/app/momentFormat")).templateClock;
}
afterEach(() => vi.doUnmock("obsidian"));

// 2026-11-26 09:05:07 local time, built from parts so the test holds in any time zone
const NOW = new Date(2026, 10, 26, 9, 5, 7);

describe("templateClock (the moment.js formats of a template)", () => {
  it("a bare date and time use the defaults, local time", async () => {
    const real = realMoment();
    const clock = (await clockWith(real))(NOW);
    expect(clock.date()).toBe("2026-11-26");
    expect(clock.time()).toBe("09:05");
  });
  it("the user's own moment.js format is honoured, both for dates and for times", async () => {
    const real = realMoment();
    const clock = (await clockWith(real))(NOW);
    expect(clock.date("dddd, D MMMM YYYY")).toBe("Thursday, 26 November 2026");
    expect(clock.date("[Week] W · YY/MM/DD")).toBe("Week 48 · 26/11/26");
    expect(clock.time("h:mm:ss A")).toBe("9:05:07 AM");
  });
  it("expandTemplate fills {{title}}, {{date}} and {{time}} through it (both creation paths use this)", async () => {
    const real = realMoment();
    const clock = (await clockWith(real))(NOW);
    const out = expandTemplate("# {{title}}\n{{date}} {{time}}\n{{date:YYYY/MM/DD}} {{time:HH.mm}} {{ date : dddd }}", { title: "A note", ...clock });
    expect(out).toBe("# A note\n2026-11-26 09:05\n2026/11/26 09.05 Thursday");
  });
  it("refuses, with a plain error, when Obsidian's moment is not a function or returns no text", async () => {
    await expect((async () => (await clockWith(undefined))(NOW))()).rejects.toThrow("not available");
    const noText = (await clockWith(() => ({ format: () => 42 })))(NOW);
    expect(() => noText.date()).toThrow("returned no text");
  });
});
