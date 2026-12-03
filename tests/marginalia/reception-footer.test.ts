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
    expect(receptionTitle({ ...populated, incomplete: true } as ReceptionPanel)).toBe("BLYG reception (2+)");
  });
  it("has more room above the divider and a smaller gap below than before", () => {
    const m = /margin:\s*var\(--size-4-(\d+)\) 0 var\(--size-4-(\d+)\)/.exec(rule(".blyg-reception-widget"));
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(8); // top: at least 32px (was 16px)
    expect(Number(m![2])).toBeLessThanOrEqual(4); // bottom: at most 16px (was 32px)
  });
});
