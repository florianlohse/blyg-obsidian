// The note footer's reception section (#334): the heading says where it comes from, and the widget's spacing leaves room above the divider
// but no big blank gap below it (before Obsidian's own Linked mentions).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { receptionTitle } from "../../src/ui/receptionBottom";
import type { ReceptionPanel } from "../../src/marginalia/wire";

const css = readFileSync("styles.css", "utf8");
const rule = (sel: string): string => new RegExp(`^${sel.replace(/\./g, "\\.")} \\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";
const empty = { status: "ready", incomplete: false, rows: [], actions: {} } as unknown as ReceptionPanel;
const populated = { ...empty, rows: [{}, {}] } as unknown as ReceptionPanel;

describe("note footer reception (#334)", () => {
  it("is headed 'BLYG reception', with the count when there are rows", () => {
    expect(receptionTitle(empty)).toBe("BLYG reception");
    expect(receptionTitle(populated)).toBe("BLYG reception (2)");
    expect(receptionTitle({ ...populated, incomplete: true })).toBe("BLYG reception (2+)");
  });
  it("has more room above the divider (48px, was 32px) and a small gap below, as padding (a block widget's margin is not reliable)", () => {
    const r = rule(".blyg-reception-widget");
    const top = /padding:\s*var\(--blyg-reception-gap-top, var\(--size-4-12, (\d+)px\)\) 0 0/.exec(r);
    expect(top).not.toBeNull();
    expect(Number(top?.[1])).toBeGreaterThanOrEqual(48); // top: at least 48px
    expect(r).not.toMatch(/margin/);
    const bottom = /padding:[^;]*var\(--blyg-reception-gap-bottom, var\(--size-4-(\d+)\)\)/.exec(rule(".blyg-reception-section"));
    expect(Number(bottom?.[1])).toBeLessThanOrEqual(2); // below the section: at most 8px
  });
  it("with nothing received the section is marked compact and keeps no bottom padding or note margin", async () => {
    expect(rule(".blyg-reception-section.is-empty")).toMatch(/padding-bottom:\s*0/);
    expect(rule(".blyg-reception-section.is-empty .blyg-reception-note")).toMatch(/margin:\s*0/);
    const added: string[] = [];
    const el = { addClass: (c: string) => void added.push(c), createDiv: () => el };
    const { drawReceptionSection } = await import("../../src/ui/receptionBottom");
    drawReceptionSection({ createDiv: () => el } as unknown as HTMLElement, empty, 0);
    expect(added).toEqual(["is-empty"]);
    added.length = 0;
    drawReceptionSection({ createDiv: () => ({ ...el, createDiv: () => ({ ...el, createDiv: () => el }) }) } as unknown as HTMLElement, { ...empty, status: "loading" }, 0);
    expect(added).toEqual([]); // loading or failed: not marked
  });
});
