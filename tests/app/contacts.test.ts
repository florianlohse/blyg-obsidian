import { describe, expect, it } from "vitest";
import { mentionTrigger } from "../../src/editor/mentionTrigger";
import { guessHandle, handleProblem, readContact, suggestContacts, type StudioContact } from "../../src/studio/contacts";
import { contactable, contactUrlOf, createContactBook } from "../../src/app/contactBook";
import { postEntries } from "../../src/ui/quickActions";
import type { StudioClient } from "../../src/studio/client";
import type { ReadingPost } from "../../src/studio/reading";

const c = (handle: string, name = ""): StudioContact => ({ id: `id-${handle}`, handle, name, url: `https://${handle}.example/` });

describe("handle grammar (as the Studio enforces it)", () => {
  it("accepts letters, digits, - and _, starting with a letter or digit, at most 39", () => {
    for (const ok of ["ada", "Ada_9", "a-b", "9lives", "x".repeat(39)]) expect(handleProblem(ok), ok).toBeNull();
    for (const bad of ["", "-ada", "_ada", "ada lovelace", "ada!", "é", "x".repeat(40)]) expect(handleProblem(bad), bad).not.toBeNull();
  });
  it("guesses a handle from a name or a host", () => {
    expect(guessHandle("Ada Lovelace")).toBe("ada-lovelace");
    expect(guessHandle("Zoë Müller")).toBe("zoe-muller");
    expect(guessHandle("https://www.one.example.com/blyg/")).toBe("one-example-com-blyg");
    expect(guessHandle("!!!")).toBe("");
    expect(handleProblem(guessHandle("A".repeat(80)))).toBeNull();
  });
  it("reads a contact row defensively", () => {
    expect(readContact({ id: "1", handle: "ada", name: "Ada", url: "https://x.example/" })).toEqual({ id: "1", handle: "ada", name: "Ada", url: "https://x.example/" });
    expect(readContact({ id: "1" })).toBeNull();
    expect(readContact(null)).toBeNull();
  });
});

describe("suggestContacts", () => {
  const book = [c("zed", "Ada Z"), c("ada"), c("adam", "Adam"), c("bob", "Roberta Ada")];
  it("puts handles that start with the typed text first, then handles or names that contain it", () => {
    expect(suggestContacts(book, "ad").map((x) => x.handle)).toEqual(["ada", "adam", "bob", "zed"]);
    expect(suggestContacts(book, "").map((x) => x.handle)).toEqual(["ada", "adam", "bob", "zed"]);
    expect(suggestContacts(book, "ADA").map((x) => x.handle)).toEqual(["ada", "adam", "bob", "zed"]);
    expect(suggestContacts(book, "q")).toEqual([]);
  });
  it("is capped", () => {
    expect(suggestContacts(Array.from({ length: 30 }, (_, i) => c(`h${i}`)), "h")).toHaveLength(8);
  });
});

describe("mentionTrigger", () => {
  it("fires for an @ at the start or after a space or bracket, with what follows", () => {
    expect(mentionTrigger("@ad", 3)).toEqual({ at: 0, query: "ad" });
    expect(mentionTrigger("Thanks @", 8)).toEqual({ at: 7, query: "" });
    expect(mentionTrigger("see (@a-b_1", 11)).toEqual({ at: 5, query: "a-b_1" });
  });
  it("does not fire inside an address, after other text, or past the cursor", () => {
    expect(mentionTrigger("mail me@example.com", 10)).toBeNull();
    expect(mentionTrigger("hello", 5)).toBeNull();
    expect(mentionTrigger("@ada and then", 13)).toBeNull();
    expect(mentionTrigger("x@ada", 5)).toBeNull();
  });
});

const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: "r1", kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: "2030-01-01T00:00:00Z", created: null, isReply: false, stubTarget: null, contentHtml: "<p>x</p>", contentMd: "", authorName: "Ada", authorUrl: null, sourceUrl: null, ...over,
});

describe("the menu entry", () => {
  it("is offered for someone else's post of a blyg with an address, only where the surface can do it", () => {
    expect(postEntries(post(), { contact: true }).map((e) => e.id)).toContain("contact");
    expect(postEntries(post()).map((e) => e.id)).not.toContain("contact");
    expect(postEntries(post({ own: true }), { contact: true }).map((e) => e.id)).not.toContain("contact");
    expect(postEntries(post({ origin: null }), { contact: true }).map((e) => e.id)).not.toContain("contact");
    expect(contactable(post({ origin: null, authorUrl: "https://a.example/" }))).toBe(true);
    expect(contactUrlOf(post({ authorUrl: "https://a.example/" }))).toBe("https://a.example/");
  });
});

function fake(opts: { contacts?: StudioContact[] | null; createFails?: string; forbidden?: boolean; resolveFails?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    contacts: async () => (calls.push("list"), opts.forbidden ? { kind: "forbidden" as const, message: "no" } : { kind: "ok" as const, value: opts.contacts === undefined ? [c("ada")] : opts.contacts }),
    createContact: async (i: { handle: string }) => (calls.push(`create:${i.handle}`), opts.createFails ? { kind: "rejected" as const, status: 409, message: opts.createFails, problems: [] } : { kind: "ok" as const, value: c(i.handle) }),
    resolveContact: async () => (calls.push("resolve"), opts.resolveFails ? { kind: "error" as const, status: 502, message: "x" } : { kind: "ok" as const, value: null }),
  } as unknown as StudioClient;
  let t = 0;
  const host = createContactBook({ build: () => ({ ok: true, studio: { client, address: { origin: "https://s.example/" } } }), now: () => t });
  return { book: host.contactBook()!, calls, tick: (ms: number) => void (t += ms), host };
}

describe("the contact book", () => {
  it("reads the list once and keeps it for a while", async () => {
    const f = fake();
    expect(await f.book.list()).toEqual({ ok: true, value: [c("ada")] });
    await f.book.list();
    expect(f.calls).toEqual(["list"]);
    f.tick(6 * 60 * 1000);
    await f.book.list();
    expect(f.calls).toEqual(["list", "list"]);
    expect(f.book.held()).toHaveLength(1);
  });
  it("says null for a Studio with no address book and a plain message for a forbidden token", async () => {
    expect(await fake({ contacts: null }).book.list()).toEqual({ ok: true, value: null });
    const r = await fake({ forbidden: true }).book.list();
    expect(r.ok).toBe(false);
  });
  it("adds a contact, then asks the Studio to resolve it, and reports whether that worked", async () => {
    const f = fake();
    await f.book.list();
    const r = await f.book.add({ handle: "@bob", name: "Bob", url: "https://bob.example/" });
    expect(r).toMatchObject({ ok: true, value: { resolved: true, contact: { handle: "bob" } } });
    expect(f.calls).toEqual(["list", "create:bob", "resolve"]);
    expect(f.book.held().map((x) => x.handle)).toEqual(["ada", "bob"]);
    const g = fake({ resolveFails: true });
    expect(await g.book.add({ handle: "bob", name: "Bob", url: "https://bob.example/" })).toMatchObject({ ok: true, value: { resolved: false } });
  });
  it("sends nothing for a bad or taken handle, and relays a refusal", async () => {
    const f = fake();
    await f.book.list();
    expect((await f.book.add({ handle: "no good", name: "B", url: "https://b.example/" })).ok).toBe(false);
    expect(await f.book.add({ handle: "ADA", name: "B", url: "https://b.example/" })).toEqual({ ok: false, message: "@ADA is already in your address book." });
    expect(f.calls).toEqual(["list"]);
    const g = fake({ createFails: "@bob is already in the book" });
    expect(await g.book.add({ handle: "bob", name: "B", url: "https://b.example/" })).toEqual({ ok: false, message: "@bob is already in the book" });
  });
});
