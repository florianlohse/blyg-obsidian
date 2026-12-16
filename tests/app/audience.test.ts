import { describe, expect, it } from "vitest";
import { responsesLine, responsesSheet, visibilityLine, type Audience } from "../../src/app/audience";
import { changeResponses } from "../../src/app/audienceChange";
import { readItem } from "../../src/studio/client";
import type { StudioClient } from "../../src/studio/client";
import type { StudioItem, StudioResponsesMode } from "../../src/studio/types";

const wire = (over: Record<string, unknown> = {}) => ({ id: "item1", revision: 3, kind: "fragment", status: "public", version: 1, contentMd: "x", dirty: false, responses: "default", ...over });

describe("reading the responses setting", () => {
  it("is kept when the Studio says it, and absent when it does not", () => {
    expect(readItem(wire({ responses: "hide" }))?.responses).toBe("hide");
    expect(readItem(wire({ responses: "weird" }))?.responses).toBeUndefined();
    const { responses: _r, ...without } = wire();
    expect(readItem(without)?.responses).toBeUndefined();
  });
});

describe("the words", () => {
  const a = (visibility: Audience["visibility"]): Audience => ({ visibility, responses: "default", revision: 2 });
  it("says that public cannot go back to private", () => {
    expect(visibilityLine(a("public"))).toMatch(/never be made private/);
    expect(visibilityLine(a("draft"))).toMatch(/Publishing makes it public/);
    expect(visibilityLine(a("withdrawn"))).toMatch(/Publish again/);
  });
  it("describes each responses mode", () => {
    for (const m of ["show", "hide", "default"] as const) expect(responsesLine(m).length).toBeGreaterThan(20);
    expect(responsesLine(null)).toMatch(/did not say/);
  });
  it("has no sheet when nothing would change, and names the consequence otherwise", () => {
    expect(responsesSheet("hide", "hide", "public")).toBeNull();
    const hide = responsesSheet("show", "hide", "public");
    expect(hide?.title).toBe("Hide responses on this item?");
    expect(hide?.lines.join(" ")).toMatch(/no longer see/);
    expect(hide?.lines.join(" ")).toMatch(/No new version/);
    expect(responsesSheet("default", "show", "draft")?.lines.join(" ")).toMatch(/not public yet/);
  });
});

function fake(opts: { item?: Partial<StudioItem> | "missing"; patch?: "ok" | "conflict" | "forbidden"; yes?: boolean } = {}) {
  const log: string[] = [];
  const notes: string[] = [];
  const item = readItem(wire({ ...(typeof opts.item === "object" ? opts.item : {}) })) as StudioItem;
  const client = {
    getItem: async () => (opts.item === "missing" ? { kind: "not-found" as const } : { kind: "ok" as const, value: item }),
    setResponses: async (id: string, to: StudioResponsesMode, rev: number) => {
      log.push(`patch ${id} ${to} @${rev}`);
      return opts.patch === "conflict" ? { kind: "conflict" as const, itemId: id, expectedRevision: rev } : opts.patch === "forbidden" ? { kind: "forbidden" as const, message: "no" } : { kind: "ok" as const, value: { ...item, responses: to } };
    },
  } as unknown as StudioClient;
  const sheets: string[] = [];
  return { deps: { client, confirm: async (s: { title: string }) => (sheets.push(s.title), opts.yes ?? true), notify: (t: string) => void notes.push(t) }, log, notes, sheets };
}

describe("changeResponses (#272)", () => {
  it("reads the item fresh, asks, then sends one change at the revision it read", async () => {
    const f = fake();
    expect(await changeResponses(f.deps, "item1", "hide")).toBe("changed");
    expect(f.sheets).toEqual(["Hide responses on this item?"]);
    expect(f.log).toEqual(["patch item1 hide @3"]);
    expect(f.notes[0]).toMatch(/hidden/);
  });
  it("sends nothing when the person says no, or when nothing would change", async () => {
    const no = fake({ yes: false });
    expect(await changeResponses(no.deps, "item1", "show")).toBe("cancelled");
    expect(no.log).toEqual([]);
    const same = fake({ item: { responses: "show" } });
    expect(await changeResponses(same.deps, "item1", "show")).toBe("same");
    expect(same.sheets).toEqual([]);
  });
  it("sends nothing when the Studio does not say the setting, or has no such item", async () => {
    const { responses: _r, ...without } = wire();
    const unknown = fake();
    unknown.deps.client.getItem = async () => ({ kind: "ok", value: readItem(without) as StudioItem });
    expect(await changeResponses(unknown.deps, "item1", "hide")).toBe("failed");
    const missing = fake({ item: "missing" });
    expect(await changeResponses(missing.deps, "item1", "hide")).toBe("failed");
    expect(missing.log).toEqual([]);
  });
  it("says what happened when the item changed meanwhile or the token cannot", async () => {
    const c = fake({ patch: "conflict" });
    expect(await changeResponses(c.deps, "item1", "hide")).toBe("failed");
    expect(c.notes[0]).toMatch(/Nothing was changed/);
    const f = fake({ patch: "forbidden" });
    await changeResponses(f.deps, "item1", "hide");
    expect(f.notes[0]).toMatch(/owner:draft/);
  });
});
