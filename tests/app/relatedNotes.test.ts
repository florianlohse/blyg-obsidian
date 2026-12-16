// #250: related notes for a post, matched on this device, inside the folders the person listed and nowhere else.
import { describe, expect, it } from "vitest";
import { createRelatedNotes, MAX_CHARS, type VaultNotes } from "../../src/app/relatedNotes";
import type { ReadingPost } from "../../src/studio/reading";

const post = (html: string): ReadingPost => ({ subscriptionId: "s", subscriptionTitle: "S", origin: null, remoteId: "r", kind: "fragment", withdrawn: false, version: 1, readVersion: null, observedAt: "", created: null, isReply: false, contentHtml: html, contentMd: "", authorName: null, authorUrl: null, sourceUrl: null });

function vault(files: Record<string, string>) {
  const read: string[] = [];
  const opened: string[] = [];
  const v: VaultNotes = {
    notes: () => Object.keys(files).map((path) => ({ path, name: path.split("/").pop()?.replace(/\.md$/, "") ?? path })),
    read: async (p) => (read.push(p), files[p] ?? ""),
    open: async (p) => void opened.push(p),
  };
  return { v, read, opened };
}

const files = {
  "Reading/Gardens.md": "Notes about gardens, compost and soil. Compost needs time.",
  "Reading/Cooking.md": "Bread and butter.",
  "Private/Diary.md": "Compost compost compost: a very private day about gardens.",
  "Ideas/Soil.md": "Soil, compost and worms.",
};

describe("related notes", () => {
  it("fails closed: with no folder listed nothing is read and a sentence says what to do", async () => {
    const t = vault(files);
    const got = await createRelatedNotes({ folders: () => "", vault: () => t.v }).relatedNotes()?.find(post("<p>compost</p>"));
    expect(got?.ok).toBe(false);
    expect(t.read).toEqual([]);
  });
  it("ranks the notes of the listed folders, with the words that matched, and never reads or names a note outside them", async () => {
    const t = vault(files);
    const got = await createRelatedNotes({ folders: () => "Reading\nIdeas", vault: () => t.v }).relatedNotes()?.find(post("<p>Compost and soil for the garden.</p>"));
    expect(got?.ok && got.hits.map((h) => h.path)).toEqual(["Ideas/Soil.md", "Reading/Gardens.md"]);
    expect(got?.ok && got.hits[0]).toMatchObject({ name: "Soil", folder: "Ideas" });
    expect(got?.ok && got.hits[0]?.because).toContain("compost");
    expect(t.read).not.toContain("Private/Diary.md"); // an excluded note is not even read
    expect(JSON.stringify(got)).not.toContain("Diary");
    expect(JSON.stringify(got)).not.toContain("private day");
  });
  it("says nothing matches when the words do not overlap, and for a post without words", async () => {
    const t = vault(files);
    const host = createRelatedNotes({ folders: () => "Reading", vault: () => t.v }).relatedNotes();
    expect(await host?.find(post("<p>Quantum chromodynamics</p>"))).toEqual({ ok: true, hits: [] });
    expect(await host?.find(post(""))).toEqual({ ok: true, hits: [] });
  });
  it("reads only the start of a long note, and skips one that cannot be read", async () => {
    const big = { "Reading/Big.md": `${"x ".repeat(MAX_CHARS)}compost`, "Reading/Bad.md": "compost" };
    const sizes: number[] = [];
    const v: VaultNotes = { notes: () => Object.keys(big).map((path) => ({ path, name: path })), read: async (p) => { if (p.endsWith("Bad.md")) throw new Error("gone"); const t = big[p as keyof typeof big]; sizes.push(t.length); return t; }, open: async () => {} };
    const got = await createRelatedNotes({ folders: () => "Reading", vault: () => v }).relatedNotes()?.find(post("<p>compost</p>"));
    expect(got).toEqual({ ok: true, hits: [] }); // the word sits beyond the part that is read
    expect(sizes[0]).toBeGreaterThan(MAX_CHARS);
  });
  it("opens the note chosen", async () => {
    const t = vault(files);
    const host = createRelatedNotes({ folders: () => "Reading", vault: () => t.v }).relatedNotes();
    await host?.open({ path: "Reading/Gardens.md", name: "Gardens", folder: "Reading", because: [] });
    expect(t.opened).toEqual(["Reading/Gardens.md"]);
  });
});
