// "List reposted items" (src/app/repostedList.ts). What a line holds is tests/repostmap.test.ts; this covers when the window opens and what it says.
import { describe, expect, it } from "vitest";
import { listRepostedItems, type RepostedListDeps } from "../../src/app/repostedList";
import { TM } from "../../src/app/threadMessages";
import { studioAddress } from "../../src/studio/address";

const ADDRESS = studioAddress({ baseUrl: "https://studio.example.com", mount: "" });
const NEW = "0123456789abcdefghjkmnpqrs";
const OLD = "zyxwvtsrqpnmkjhgfedcba9876";
const note = (name: string, over: Record<string, unknown> = {}) => ({ name, frontmatter: { blyg_origin: "https://studio.example.com/", blyg_id: NEW, blyg_previous: { id: OLD, origin: "https://old.example.com/" }, ...over } });

function rig(notes: Array<{ name: string; frontmatter: Record<string, unknown> }>, address = ADDRESS) {
  const r = { notices: [] as Array<[string, number]>, shown: [] as Array<{ title: string; intro: string; text: string; done: (ok: boolean) => void }>, deps: undefined as unknown as RepostedListDeps };
  r.deps = {
    address: () => address, oldOrigin: () => "https://old.example.com/", studioNotes: () => notes,
    showText: (title, intro, text, done) => void r.shown.push({ title, intro, text, done }), notify: (t, ms) => void r.notices.push([t, ms]),
  };
  return r;
}

describe("List reposted items", () => {
  it("no Studio set up: says so, opens no window", () => {
    const r = rig([], null);
    listRepostedItems(r.deps);
    expect(r.notices).toEqual([[TM.noStudioSetUp, 8000]]);
    expect(r.shown).toEqual([]);
  });
  it("no reposted note: says so", () => {
    const r = rig([note("Plain", { blyg_previous: undefined })]);
    listRepostedItems(r.deps);
    expect(r.notices).toEqual([[TM.noRepostedNotes, 10000]]);
    expect(r.shown).toEqual([]);
  });
  it("one reposted note: a window with the line to copy, and the singular wording", () => {
    const r = rig([note("Essay")]);
    listRepostedItems(r.deps);
    expect(r.shown).toHaveLength(1);
    expect(r.shown[0]?.title).toBe("Reposted items");
    expect(r.shown[0]?.intro).toContain("1 note in Studio folders was reposted.");
    expect(r.shown[0]?.text).toContain(`fragment ${OLD} ${NEW}`);
    expect(r.shown[0]?.text).toContain("# Essay");
  });
  it("several notes, one without an old address: the plural and the count of those without", () => {
    const r = rig([note("A"), note("B", { blyg_previous: { id: OLD } })]);
    listRepostedItems({ ...r.deps, oldOrigin: () => "" });
    expect(r.shown[0]?.intro).toContain("2 notes in Studio folders were reposted; 1 without an old address (shown as -).");
  });
  it("a double repost: the window warns that the map is ambiguous (#227)", () => {
    const r = rig([note("A"), note("B", { blyg_id: "9123456789abcdefghjkmnpqrs" })]);
    listRepostedItems(r.deps);
    expect(r.shown[0]?.intro).toContain("1 old id is listed more than once");
    expect(r.shown[0]?.text).toContain("# WARNING:");
  });
  it("tells whether copying worked", () => {
    const r = rig([note("Essay")]);
    listRepostedItems(r.deps);
    r.shown[0]?.done(true);
    r.shown[0]?.done(false);
    expect(r.notices).toEqual([["Copied.", 5000], ["Could not copy: the text is selected, copy it by hand.", 5000]]);
  });
});
