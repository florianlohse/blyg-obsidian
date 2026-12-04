// hub 332 (second report): a plain `![[Note name]]` of one's OWN published note must translate to its id, in both modes; an unpublished one stays refused.
import { describe, expect, it } from "vitest";
import { translateNameEmbeds } from "../../src/publish/embeds";
import { translateStudioNames } from "../../src/studio/text";
import type { VaultPort } from "../../src/platform/ports";

const ID = "01hzx3k9m2n4p5q6r7s8t9v0wx".slice(0, 26);
const ORIGIN = "https://studio.example.com";
type Fm = Record<string, Record<string, unknown> | undefined>;
// `cache` is what Obsidian's metadata cache holds per path; a missing entry is a note it has not indexed yet.
const vaultOf = (cache: Fm, names: Record<string, string> = { "Own note": "Own/Own note.md" }): VaultPort => ({
  read: async () => "",
  blygId: (n) => cache[n.path]?.blyg_id,
  frontmatterValue: (n, k) => cache[n.path]?.[k],
  resolveLink: (t) => (names[t] ? { path: names[t], extension: "md" } : null),
  updateFrontmatter: async () => {},
});
const published = { blyg_id: ID, blyg_origin: ORIGIN, blyg_hoppers_sent: ["a"], blyg_version: 1 };

describe("plain transclusion of an own published note", () => {
  it("studio route: translates to the id (hoppers record present)", () => {
    const r = translateStudioNames("![[Own note]]", { vault: vaultOf({ "Own/Own note.md": published }), routes: [{ vaultPrefix: "Own/", mode: "studio", label: "s" }], fromPath: "Own/Thread.md", origin: ORIGIN, fragmentCharCap: 500 });
    expect(r.problems).toEqual([]);
    expect(r.text).toBe(`![[${ID}]]`);
  });
  it("blyg route: translates to the id", () => {
    const r = translateNameEmbeds("![[Own note]]", { vault: vaultOf({ "Own/Own note.md": { blyg_id: ID } }), routes: [{ vaultPrefix: "Own/", mode: "blyg", label: "b" }], fromPath: "Own/Thread.md" });
    expect(r.problems).toEqual([]);
    expect(r.text).toBe(`![[${ID}]]`);
  });
  it("a note without a record stays refused (fail closed), in both modes", () => {
    const ctxS = { vault: vaultOf({ "Own/Own note.md": {} }), routes: [{ vaultPrefix: "Own/", mode: "studio" as const, label: "s" }], fromPath: "Own/Thread.md", origin: ORIGIN, fragmentCharCap: 500 };
    expect(translateStudioNames("![[Own note]]", ctxS).problems).toHaveLength(1);
    const ctxB = { vault: vaultOf({}), routes: [{ vaultPrefix: "Own/", mode: "blyg" as const, label: "b" }], fromPath: "Own/Thread.md" };
    expect(translateNameEmbeds("![[Own note]]", ctxB).problems).toHaveLength(1);
  });
});
