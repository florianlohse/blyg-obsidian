// #268: bring an earlier version of your own item back into its note, after a preview, without overwriting an edit made meanwhile.
import { describe, expect, it } from "vitest";
import { previewOf, restorable, restoreVersion, type RestoreDeps, type VersionChoice } from "../../src/app/restoreVersion";

const v = (version: number, contentMd: string, over: Partial<VersionChoice> = {}): VersionChoice => ({ version, publishedAt: "2026-12-01T10:00:00Z", note: null, contentMd, withdrawn: false, ...over });

function rig({ bodies: given, ...over }: Partial<RestoreDeps> & { bodies?: string[] } = {}) {
  const log: string[] = [];
  const bodies = given ?? ["\nfive five five\n"];
  let i = 0;
  const deps: RestoreDeps = {
    versions: async () => ({ ok: true, versions: [v(5, "five five five"), v(2, "two two"), v(3, "", {}), v(4, "gone", { withdrawn: true })], complete: true }),
    body: async () => bodies[Math.min(i++, bodies.length - 1)] ?? "",
    pick: async (list) => (log.push(`pick:${list.map((x) => x.version).join(",")}`), list.find((x) => x.version === 2) ?? null),
    confirm: async (p) => (log.push(`confirm:v${p.version}:+${p.diff.addedWords}-${p.diff.removedWords}`), true),
    replace: async (expected, replacement) => void log.push(`replace:${JSON.stringify(expected)}->${JSON.stringify(replacement)}`),
    notify: (t) => void log.push(`notify:${t.slice(0, 30)}`),
    ...over,
  };
  return { deps, log };
}

describe("restoreVersion", () => {
  it("offers only versions with a text, previews, then replaces the text and keeps the blank line under the properties", async () => {
    const r = rig();
    expect(await restoreVersion(r.deps)).toBe("restored");
    expect(r.log[0]).toBe("pick:5,2");
    expect(r.log[1]).toBe("confirm:v2:+2-3");
    expect(r.log[2]).toBe(`replace:${JSON.stringify("\nfive five five\n")}->${JSON.stringify("\ntwo two\n")}`);
    expect(r.log[3]).toContain("notify:The note now says version 2");
  });
  it("changes nothing when the window is cancelled, at either step", async () => {
    const a = rig({ pick: async () => null });
    expect(await restoreVersion(a.deps)).toBe("cancelled");
    const b = rig({ confirm: async () => false });
    expect(await restoreVersion(b.deps)).toBe("cancelled");
    expect(a.log.concat(b.log).some((l) => l.startsWith("replace"))).toBe(false);
  });
  it("never overwrites an edit made while the preview was open: the replacement is refused and said", async () => {
    const r = rig({ replace: async () => { throw new Error("The note changed meanwhile."); } });
    expect(await restoreVersion(r.deps)).toBe("failed");
    expect(r.log.at(-1)).toContain("notify:The note changed while you");
  });
  it("previews the note as it is when the version was picked, not as it was when the list opened", async () => {
    const r = rig({ bodies: ["\nold\n", "\nfive five five edited\n"] });
    await restoreVersion(r.deps);
    expect(r.log.find((l) => l.startsWith("replace"))).toContain("five five five edited");
  });
  it("says so when the note already holds that text, and when there is nothing to restore or the Studio cannot be read", async () => {
    const same = rig({ bodies: ["\ntwo two\n"] });
    expect(await restoreVersion(same.deps)).toBe("nothing");
    expect(same.log.some((l) => l.startsWith("confirm"))).toBe(false);
    const none = rig({ versions: async () => ({ ok: true, versions: [v(1, "x", { withdrawn: true })], complete: true }) });
    expect(await restoreVersion(none.deps)).toBe("nothing");
    const down = rig({ versions: async () => ({ ok: false, message: "down" }) });
    expect(await restoreVersion(down.deps)).toBe("failed");
    expect(down.log).toEqual(["notify:down"]);
  });
});

describe("helpers", () => {
  it("restorable drops the end cap and empty texts", () => {
    expect(restorable([v(1, "a"), v(2, "", {}), v(3, "b", { withdrawn: true })]).map((x) => x.version)).toEqual([1]);
  });
  it("previewOf compares against the note's text", () => {
    const p = previewOf(v(2, "a b c"), "a b");
    expect(p.diff.addedWords).toBe(1);
    expect(p.diff.removedWords).toBe(0);
  });
});
