// #292: a note chooses whether single line breaks are kept (default) or joined into paragraphs (`blyg_breaks: join`), and the panel's switch writes that property.
import { describe, expect, it } from "vitest";
import { toggleLineBreaks } from "../../src/app/noteCommands";
import { BREAKS_KEY, joinLinesOf, prepareStudioText } from "../../src/studio/text";
import type { VaultPort } from "../../src/platform/ports";
import { makeStudioWorld } from "./world";

const BODY = "First line\nsecond line\n\nNext paragraph";
const base = makeStudioWorld().deps.vault;
const withBreaks = (value: unknown): VaultPort => ({ ...base, frontmatterValue: (note, key) => (key === BREAKS_KEY ? value : base.frontmatterValue(note, key)) });
const ctx = (vault: VaultPort) => ({ vault, routes: [], fromPath: "studio/T.md", origin: "https://studio.test/", fragmentCharCap: 1000 });

describe("the note's choice about single line breaks", () => {
  it("only the value 'join' joins", () => {
    expect(joinLinesOf("join")).toBe(true);
    for (const v of [undefined, "keep", "", true, 1, null]) expect(joinLinesOf(v)).toBe(false);
  });
  it("by default a single break is kept as a hard break, as before", () => expect(prepareStudioText(BODY, "fragment", ctx(withBreaks(undefined))).contentMd).toBe("First line  \nsecond line\n\nNext paragraph"));
  it("with blyg_breaks: join the lines are sent as they are", () => expect(prepareStudioText(BODY, "fragment", ctx(withBreaks("join"))).contentMd).toBe(BODY));
  it("the two choices send different text, so the panel sees changes not sent and a publish is not a no-op", () => {
    const a = prepareStudioText(BODY, "fragment", ctx(withBreaks(undefined))).contentMd;
    const b = prepareStudioText(BODY, "fragment", ctx(withBreaks("join"))).contentMd;
    expect(a).not.toBe(b);
  });
});

describe("the panel's switch", () => {
  const run = async (fm: Record<string, unknown>, file: string | null = "note.md") => {
    const notes: string[] = [];
    await toggleLineBreaks({ file: () => file, update: async (_f, fn) => fn(fm), notify: (t) => void notes.push(t) });
    return notes;
  };
  it("sets the property when it is absent, and says the update must be published", async () => {
    const fm: Record<string, unknown> = {};
    const notes = await run(fm);
    expect(fm[BREAKS_KEY]).toBe("join");
    expect(notes[0]).toContain("joined");
    expect(notes[0]).toContain("Publish the update");
  });
  it("removes it when it is 'join', going back to the default", async () => {
    const fm: Record<string, unknown> = { [BREAKS_KEY]: "join", other: 1 };
    const notes = await run(fm);
    expect(fm).toEqual({ other: 1 });
    expect(notes[0]).toContain("kept");
  });
  it("with no note open it changes nothing and says so", async () => {
    const fm: Record<string, unknown> = {};
    const notes = await run(fm, null);
    expect(fm).toEqual({});
    expect(notes).toHaveLength(1);
  });
});
