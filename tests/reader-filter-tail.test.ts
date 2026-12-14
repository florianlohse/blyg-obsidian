// #209: the Feed's Sort & filter menu says how many posts the choices leave.
import { describe, expect, it } from "vitest";
import { countText, drawFilterTail } from "../src/ui/readerFilterTail";

describe("countText", () => {
  it("says the plain number when nothing is held back", () => {
    expect(countText(87, 87)).toBe("87 posts");
    expect(countText(1, 1)).toBe("1 post");
  });
  it("says how many of the whole the choices keep, also when none", () => {
    expect(countText(12, 87)).toBe("12 of 87 posts");
    expect(countText(1, 87)).toBe("1 of 87 posts");
    expect(countText(0, 87)).toBe("0 of 87 posts");
    expect(countText(0, 1)).toBe("0 of 1 post");
  });
});

describe("drawFilterTail", () => {
  const rig = (filtered: boolean) => {
    const made: Array<{ tag: string; cls: string; text: string; attr: Record<string, string> }> = [];
    const chips = { createSpan: (o: { cls: string; text: string; attr: Record<string, string> }) => { made.push({ tag: "span", ...o }); return {} as HTMLElement; } } as unknown as HTMLElement;
    const buttons: string[] = [];
    drawFilterTail(chips, { shown: 3, total: 9, filtered, button: (text) => { buttons.push(text); return {} as HTMLElement; }, clear: () => {} });
    return { made, buttons };
  };
  it("always draws the count, as a polite status", () => {
    const { made } = rig(false);
    expect(made).toHaveLength(1);
    expect(made[0]?.text).toBe("3 of 9 posts");
    expect(made[0]?.attr).toMatchObject({ role: "status" });
  });
  it("offers Clear filter only while a choice is set", () => {
    expect(rig(false).buttons).toEqual([]);
    expect(rig(true).buttons).toEqual(["Clear filter"]);
  });
});
