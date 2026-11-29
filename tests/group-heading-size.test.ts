// A same-author group's heading is always the ordinary story headline size, never the lead size the first story of a run gets (device report: two groups on one page had different heading sizes).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const rules = css.split("\n").filter((l) => /^[^/\s].*\{.*\}\s*$/.test(l));
const sizeOf = (l: string): number | null => Number(/font-size:\s*calc\(var\(--font-text-size, 16px\) \* ([\d.]+)\)/.exec(l)?.[1] ?? NaN) || null;

describe("the heading size of a same-author group", () => {
  it("the lead-size rule (first story of a run, 1.9) leaves a group out", () => {
    const lead = rules.filter((l) => sizeOf(l) === 1.9 && /blyg-story-headline/.test(l));
    expect(lead).toHaveLength(1);
    expect(lead[0]).toContain(":not(.blyg-story-group)");
  });
  it("every other rule that sizes a story headline sets the ordinary size (1.5): a group takes it, whatever its place", () => {
    const sized = rules.filter((l) => /blyg-story-headline/.test(l) && sizeOf(l) !== null && sizeOf(l) !== 1.9);
    expect(sized.length).toBeGreaterThan(0);
    for (const l of sized) expect(sizeOf(l), l.slice(0, 80)).toBe(1.5);
  });
  it("no rule gives the group heading a size of its own (it would silently lose to the story rules)", () => {
    expect(rules.filter((l) => /blyg-group-headline/.test(l) && sizeOf(l) !== null)).toEqual([]);
  });
});
