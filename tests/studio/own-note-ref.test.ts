// Owner decision 2026-12-04: Insert quote / Insert link write a plain `![[Note]]` / `[[Note]]` for an own item that has exactly one published note in
// the vault, and the id form only for other people's posts, items without a note, ambiguous or withdrawn notes. A passage keeps the id form.
import { describe, expect, it } from "vitest";
import { wholeRef, writtenRef, type StudioPick } from "../../src/studio/picker";
import { ownNoteName, translateStudioNames } from "../../src/studio/text";
import { quoteBlockOf } from "../../src/app/threadCommands";
import { STUDIO_ORIGIN, idOf } from "./fake-studio";
import { makeStudioWorld, tapStudio, type StudioWorld } from "./world";

async function world(): Promise<{ w: StudioWorld; id: string }> {
  const w = makeStudioWorld({ vault: { "studio/Fragment one.md": "A first thought.\n", "studio/Thread.md": "---\nblyg_kind: thread\n---\nMy answer.\n" } });
  expect((await tapStudio(w, "studio/Fragment one.md")).status).toBe("published");
  return { w, id: idOf(1) };
}
const ctxOf = (w: StudioWorld) => ({ vault: w.deps.vault, routes: w.deps.settings.routes, fromPath: "studio/Thread.md", origin: STUDIO_ORIGIN, fragmentCharCap: 800 });
const ownPick = (id: string): StudioPick => ({ source: "studio", id, kind: "fragment", title: "t", detail: "d", subscriptionId: null, label: "A first thought", origin: null });
const otherPick = (id: string): StudioPick => ({ ...ownPick(id), subscriptionId: "sub", origin: "https://other.example.com", label: "Blog: words" });

describe("own item with a note in the vault", () => {
  it("a whole quote or link is written by the note's name, and that text goes out again as the same id", async () => {
    const { w, id } = await world();
    const name = ownNoteName(id, ctxOf(w), w.deps.edit!);
    expect(name).toBe("Fragment one");
    const ref = wholeRef(ownPick(id), "", () => name);
    expect(ref).toBe("Fragment one");
    const text = `![[${ref}]]\n\nSee [[${ref}]].`;
    const out = translateStudioNames(text, ctxOf(w));
    expect(out.problems).toEqual([]);
    expect(out.text).toBe(`![[${id}]]\n\nSee [[${id}]].`);
  });
  it("two notes with the id, a withdrawn note and a note of another origin give no name (the id form stays)", async () => {
    const { w, id } = await world();
    w.local.set("studio/Copy.md", w.local.get("studio/Fragment one.md") ?? "");
    expect(ownNoteName(id, ctxOf(w), w.deps.edit!)).toBeNull();
    w.local.delete("studio/Copy.md");
    expect(ownNoteName("7c9wk2n4h6q1x8v0z3m5rjy2ke", ctxOf(w), w.deps.edit!)).toBeNull();
    w.local.set("studio/Fragment one.md", (w.local.get("studio/Fragment one.md") ?? "").replace("blyg_version: 1", "blyg_version: 1\nblyg_withdrawn: true"));
    expect(ownNoteName(id, ctxOf(w), w.deps.edit!)).toBeNull();
  });
});

describe("what stays in the id form", () => {
  it("another blyg's post, and an own item with no note", () => {
    expect(wholeRef(otherPick("7c9wk2n4h6q1x8v0z3m5rjy2ke"), "", () => "Never used")).toBe("7c9wk2n4h6q1x8v0z3m5rjy2ke | Blog: words");
    expect(wholeRef(ownPick("7c9wk2n4h6q1x8v0z3m5rjy2ke"), "", () => null)).toBe("7c9wk2n4h6q1x8v0z3m5rjy2ke | A first thought");
  });
  it("a note of the vault keeps its link text", () => {
    expect(wholeRef({ ...ownPick("x"), source: "vault", path: "studio/N.md" }, "N", () => null)).toBe("N");
  });
  it("a passage of an own item keeps writtenRef (the id form) with the quoted lines", () => {
    const block = quoteBlockOf(writtenRef(ownPick("7c9wk2n4h6q1x8v0z3m5rjy2ke"), ""), { kind: "passage", selected: "first thought" });
    expect(block).toEqual({ ok: true, text: "![[7c9wk2n4h6q1x8v0z3m5rjy2ke | A first thought]]\n> first thought" });
  });
});
