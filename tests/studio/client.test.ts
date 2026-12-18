import { describe, expect, it } from "vitest";
import { UNAUTHORIZED_NOTE, contractCacheFor, createContractCache, createStudioClient, readItem } from "../../src/studio/client";
import type { ContractVerdict } from "../../src/studio/version";
import { studioAddress } from "../../src/studio/address";
import { createStudioHttp } from "../../src/studio/http";
import { idleTimers } from "../helpers";
import { FakeStudio, STUDIO_HOST, STUDIO_TOKEN } from "./fake-studio";

function setup() {
  const studio = new FakeStudio();
  const address = studioAddress({ baseUrl: STUDIO_HOST, mount: "" });
  if (!address) throw new Error("address");
  const client = createStudioClient({ http: createStudioHttp({ transport: studio.transport, timers: idleTimers, address }), token: STUDIO_TOKEN });
  return { studio, client };
}

describe("studio client: the own-posts read does not make the Studio rewrite its reading order (Cloudflare budget, docs/CLOUDFLARE-LOAD.md)", () => {
  const readings = (studio: FakeStudio) => studio.seen.filter((s) => s.method === "GET" && s.path.startsWith("/api/reading?")).map((s) => s.path);

  it("contract 6: GET /reading asks for the order newest (the default order rewrites the stored order, 2 rows a post, on every read after a poll)", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "6.2.0";
    await client.listOwnReading();
    expect(readings(studio)).toEqual(["/api/reading?order=newest&limit=50"]);
  });

  it.each(["5.14.0", "6.0.0", "6.1.0"])("contract %s: asked as before, no order (Studio 0.67.0, contract 6.0.0, answers the parameter with a 400)", async (v) => {
    const { client, studio } = setup();
    studio.contractVersion = v;
    await client.listOwnReading();
    expect(readings(studio)).toEqual(["/api/reading?limit=50"]);
  });
});

describe("studio client: contract 5 and 6 side by side (E1)", () => {
  const counters = (studio: FakeStudio) => studio.seen.filter((s) => s.path === "/api/changes");

  it("contract 5, which lists getChanges: reads the change counters", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "5.14.0";
    expect(await client.changes()).toMatchObject({ kind: "ok", value: { epoch: "epoch1", domains: { reading: 1, subscriptions: 1 } } });
    expect(counters(studio)).toHaveLength(1);
  });

  it("contract 6, which does not list it: asks nothing, and says there are no counters (null)", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "6.2.0";
    expect(await client.changes()).toEqual({ kind: "ok", value: null });
    expect(counters(studio)).toEqual([]);
  });

  it("the list decides, not the version: a 6.x that lists getChanges is asked, a 5.x that does not is not", async () => {
    const six = setup();
    six.studio.contractVersion = "6.4.0";
    six.studio.operationsListed = ["getCapabilities", "getChanges"];
    six.studio.changeCounters = { epoch: "e9", domains: { reading: 3 } };
    expect(await six.client.changes()).toMatchObject({ kind: "ok", value: { epoch: "e9" } });
    const five = setup();
    five.studio.operationsListed = ["getCapabilities"];
    expect(await five.client.changes()).toEqual({ kind: "ok", value: null });
    expect(counters(five.studio)).toEqual([]);
  });

  it("a Studio updated to contract 6 while the plugin runs: the 404 makes the next call ask what it offers again", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "5.14.0";
    expect(await client.changes()).toMatchObject({ kind: "ok", value: { epoch: "epoch1" } });
    studio.contractVersion = "6.2.0"; // the Studio was updated: /changes is gone, the capabilities say so
    expect(await client.changes()).toEqual({ kind: "not-found" });
    expect(await client.changes()).toEqual({ kind: "ok", value: null });
    expect(counters(studio)).toHaveLength(2); // the second look at the counters, the 404, was the last
  });

  it("an unreadable capabilities answer is not a reason to call /changes", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/capabilities", { status: 200, text: '{"contractVersion":"6.2.0"}', headers: {} });
    expect(await client.changes()).toEqual({ kind: "ok", value: null });
    expect(counters(studio)).toEqual([]);
  });

  it("both contracts: the same client does its ordinary work", async () => {
    for (const v of ["5.2.0", "5.14.0", "6.0.0", "6.2.0"]) {
      const { client, studio } = setup();
      studio.contractVersion = v;
      expect(await client.countItems(), v).toEqual({ kind: "ok", value: 0 });
      const created = await client.createItem({ kind: "fragment", contentMd: "x" });
      expect(created.kind, v).toBe("ok");
    }
  });
});

describe("studio client", () => {
  it("creates, reads, updates, publishes and withdraws, each command naming the revision it acts on", async () => {
    const { client, studio } = setup();
    const created = await client.createItem({ kind: "fragment", contentMd: "one" });
    expect(created).toMatchObject({ kind: "ok", value: { status: "draft", version: 0, revision: 1, contentMd: "one", dirty: true, kind: "fragment" } });
    const id = created.kind === "ok" ? created.value.id : "";
    const updated = await client.updateItem(id, { contentMd: "two" }, 1);
    expect(updated).toMatchObject({ kind: "ok", value: { contentMd: "two", revision: 2 } });
    expect(await client.publish(id, "first", 2)).toEqual({ kind: "ok", value: { version: 1, revision: 3 } });
    const got = await client.getItem(id);
    expect(got).toMatchObject({ kind: "ok", value: { status: "public", version: 1, revision: 3, dirty: false, published: { version: 1, contentMd: "two", note: "first" } } });
    expect(await client.withdraw(id, undefined, 3)).toEqual({ kind: "ok", value: { version: 2, revision: 4 } });
    expect(await client.getItem(id)).toMatchObject({ kind: "ok", value: { status: "withdrawn", kind: "fragment" } });
    // the wire is contract 5: camelCase, and the revision travels in the body
    expect(studio.writes().map((w) => w.body)).toEqual([
      { mode: "blank", kind: "fragment", contentMd: "one" },
      { contentMd: "two", expectedRevision: 1 },
      { expectedRevision: 2, note: "first" },
      { expectedRevision: 3 },
    ]);
  });

  it("a stale revision is a conflict that names the item and the revision that was sent; nothing is changed", async () => {
    const { client, studio } = setup();
    const item = studio.seed({ content_md: "x" });
    studio.editThere(item.id, "edited in the Studio");
    expect(await client.updateItem(item.id, { contentMd: "mine" }, 1)).toEqual({ kind: "conflict", itemId: item.id, expectedRevision: 1 });
    expect(await client.publish(item.id, undefined, 1)).toEqual({ kind: "conflict", itemId: item.id, expectedRevision: 1 });
    expect(await client.withdraw(item.id, undefined, 1)).toEqual({ kind: "conflict", itemId: item.id, expectedRevision: 1 });
    expect(await client.deleteItem(item.id, 1)).toEqual({ kind: "conflict", itemId: item.id, expectedRevision: 1 });
    expect(studio.items.get(item.id)).toMatchObject({ content_md: "edited in the Studio", version: 0, revision: 2 });
  });

  it("deleting a draft sends a JSON body with the revision (contract 5 requires one on DELETE)", async () => {
    const { client, studio } = setup();
    const item = studio.seed({ content_md: "x" });
    expect(await client.deleteItem(item.id, 1)).toEqual({ kind: "ok", value: null });
    expect(studio.seen.at(-1)).toMatchObject({ method: "DELETE", body: { expectedRevision: 1 } });
    expect(studio.items.has(item.id)).toBe(false);
  });

  it("an item that does not exist is not-found, not an error", async () => {
    const { client } = setup();
    expect(await client.getItem("a0000000000000000000000099")).toEqual({ kind: "not-found" });
  });

  it("maps statuses: 401 unauthorized, 403 forbidden, other 4xx rejected with Studio's words, 5xx error", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/items/summary", { status: 401, text: '{"code":"unauthorized","message":"unauthorized"}' });
    expect(await client.countItems()).toEqual({ kind: "unauthorized", message: UNAUTHORIZED_NOTE }); // never the Studio's bare "unauthorized"
    studio.forced.set("GET /api/items/summary", { status: 403, text: '{"code":"forbidden","message":"missing scope owner:read"}' });
    expect(await client.countItems()).toEqual({ kind: "forbidden", message: "missing scope owner:read" });
    studio.forced.set("POST /api/items", { status: 400, text: '{"code":"invalid-input","message":"bad body","details":{"errors":[{"directive":"![[x]]","reason":"unknown item"}]}}' });
    expect(await client.createItem({ kind: "fragment", contentMd: "x" })).toEqual({ kind: "rejected", status: 400, message: "bad body", code: "invalid-input", problems: [{ directive: "![[x]]", reason: "unknown item" }] });
    studio.forced.set("GET /api/items/summary", { status: 502, text: "<html>bad gateway</html>" });
    expect(await client.countItems()).toEqual({ kind: "error", status: 502, message: "" });
  });

  it("an answer in an unexpected form is an error, never a guess", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/items/summary", { status: 200, text: '{"all":"many"}' });
    expect(await client.countItems()).toMatchObject({ kind: "error", status: 200 });
    studio.forced.set("POST /api/preview", { status: 200, text: '{"nothtml":1}' });
    expect(await client.preview({ contentMd: "x", kind: "fragment" })).toMatchObject({ kind: "error" });
    studio.forced.set("POST /api/items", { status: 201, text: '{"id":"x"}' });
    expect(await client.createItem({ kind: "fragment", contentMd: "x" })).toMatchObject({ kind: "error" });
    // contract 5 items carry a revision: an item without one (a contract-4 answer) is not an item
    studio.forced.set("POST /api/items", { status: 201, text: JSON.stringify({ id: "x", kind: "fragment", status: "draft", version: 0, contentMd: "x", dirty: true }) });
    expect(await client.createItem({ kind: "fragment", contentMd: "x" })).toMatchObject({ kind: "error" });
  });

  it("previews both shapes: a fragment's linkErrors and a thread's errors", async () => {
    const { client, studio } = setup();
    studio.previewProblems = [{ directive: "[[zz]]", reason: "unknown item" }];
    const frag = await client.preview({ contentMd: "x", kind: "fragment" });
    const thread = await client.preview({ contentMd: "x", kind: "thread", itemId: "a0000000000000000000000001" });
    expect(frag).toMatchObject({ kind: "ok", value: { html: "<p>x</p>", problems: [{ directive: "[[zz]]", reason: "unknown item" }] } });
    expect(thread).toMatchObject({ kind: "ok", value: { problems: [{ directive: "[[zz]]", reason: "unknown item" }] } });
  });

  it("a thread's preview says what it quotes: item, version, passage, and the other blyg for a remote item", async () => {
    const { client, studio } = setup();
    const own = studio.seed({ content_md: "x", status: "public", version: 2 });
    studio.importItem({ remote_id: "095s4h48j67mnbf6hq8vatc2d4", content_md: "y", origin: "https://blog-b.test/" });
    const md = `![[${own.id}]]\n> a part\n\n![[095s4h48j67mnbf6hq8vatc2d4 | label]]\n\n![[a0000000000000000000000099]]`;
    const out = await client.preview({ contentMd: md, kind: "thread" });
    expect(out).toMatchObject({
      kind: "ok",
      value: { quotes: [{ id: own.id, version: 2, passage: "a part", origin: null }, { id: "095s4h48j67mnbf6hq8vatc2d4", version: 1, passage: null, origin: "https://blog-b.test/" }] },
    });
    expect((await client.preview({ contentMd: "x", kind: "fragment" })).kind === "ok" && (await client.preview({ contentMd: "x", kind: "fragment" }))).toMatchObject({ value: { quotes: [] } });
  });

  it("searches, with an empty query listing everything, and reads what it needs of each row", async () => {
    const { client, studio } = setup();
    studio.seed({ content_md: "Own words.", status: "public", version: 1 });
    studio.importItem({ remote_id: "095s4h48j67mnbf6hq8vatc2d4", content_md: "Imported words." });
    const all = await client.search({});
    expect(all).toMatchObject({ kind: "ok", value: { items: [{ source: "mine", subscriptionId: null, sourceTitle: null }, { source: "imported", subscriptionId: "sub1", sourceTitle: "Blog B", kind: "fragment", version: 1 }] } });
    expect(await client.search({ q: "imported", source: "imported", limit: 5 })).toMatchObject({ kind: "ok", value: { items: [{ source: "imported" }] } });
    expect(studio.seen.at(-1)?.path).toBe("/api/search?limit=5&source=imported&q=imported");
  });

  it("skips search rows it cannot read, and refuses an answer that is not a list", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/search", { status: 200, text: JSON.stringify({ items: [{ id: "x" }, { id: "a", kind: "fragment", version: 1, source: "mine" }], page: { limit: 20, nextCursor: null } }) });
    expect(await client.search({})).toMatchObject({ kind: "ok", value: { items: [{ id: "a", label: "", excerpt: "" }] } });
    studio.forced.set("GET /api/search", { status: 200, text: '{"items":"no"}' });
    expect(await client.search({})).toMatchObject({ kind: "error", status: 200 });
    studio.forced.set("GET /api/search", { status: 403, text: '{"code":"forbidden","message":"missing scope owner:read"}' });
    expect((await client.search({})).kind).toBe("forbidden");
  });

  it("reads the change notes of an imported item from its history (a GET), keeps only entries with a note, and refuses a shape it does not know", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/imports/sub1/x/history", { status: 200, text: JSON.stringify({ current: 3, withdrawn: false, changelog: [{ version: 1, at: "t", note: null, pinned: false, generated: false }, { version: 2, at: "t", note: "  ", pinned: false, generated: false }, { version: 3, at: "t", note: "Fixed a figure", pinned: false, generated: true }, { version: "x", note: "bad" }] }) });
    expect(await client.importedNotes("sub1", "x")).toEqual({ kind: "ok", value: { notes: [{ version: 3, note: "Fixed a figure" }] } });
    studio.forced.set("GET /api/imports/sub1/x/history", { status: 200, text: '{"changelog":"no"}' });
    expect(await client.importedNotes("sub1", "x")).toMatchObject({ kind: "error", status: 200 });
    studio.forced.set("GET /api/imports/sub1/x/history", { status: 404, text: '{"code":"not-found"}' });
    expect(await client.importedNotes("sub1", "x")).toEqual({ kind: "not-found" });
  });

  it("reads an imported item, and says not-found for one it does not hold", async () => {
    const { client, studio } = setup();
    studio.importItem({ remote_id: "095s4h48j67mnbf6hq8vatc2d4", content_md: "Imported words.", version: 3 });
    expect(await client.getImported("sub1", "095s4h48j67mnbf6hq8vatc2d4")).toMatchObject({ kind: "ok", value: { id: "095s4h48j67mnbf6hq8vatc2d4", kind: "fragment", version: 3, state: "current", contentHtml: "<p>Imported words.</p>\n", contentMd: "Imported words.", row: { remoteId: "095s4h48j67mnbf6hq8vatc2d4", observedAt: "2026-10-22T09:00:00Z" } } });
    expect(await client.getImported("sub1", "a0000000000000000000000099")).toEqual({ kind: "not-found" });
    studio.forced.set("GET /api/imports/sub1/x", { status: 200, text: '{"version":"3"}' });
    expect(await client.getImported("sub1", "x")).toMatchObject({ kind: "error" });
  });

  it("reads the public manifest", async () => {
    const { client } = setup();
    expect(await client.manifest()).toEqual({ kind: "ok", value: { generator: "blygger-studio/0.51.0", protocol: "0.4", site: "https://studio.test/", title: "Test blyg" } });
  });

  it("Studio's words are redacted and shortened before they can reach a notice", async () => {
    const { client, studio } = setup();
    studio.forced.set("GET /api/items/summary", { status: 500, text: JSON.stringify({ code: "internal", message: `trace ${STUDIO_TOKEN} ${"x".repeat(500)}` }) });
    const res = await client.countItems();
    expect(res.kind).toBe("error");
    expect(JSON.stringify(res)).not.toContain(STUDIO_TOKEN);
    expect(res.kind === "error" && res.message.length).toBeLessThanOrEqual(300);
  });
});

describe("readItem", () => {
  const base = { id: "a0000000000000000000000001", revision: 4, kind: "fragment", status: "public", version: 2, contentMd: "x", dirty: false };
  it("takes the kind and the revision as they are", () => {
    expect(readItem({ ...base, kind: "thread" })).toMatchObject({ kind: "thread", revision: 4 });
    expect(readItem({ ...base })).toMatchObject({ kind: "fragment", revision: 4, status: "public" });
  });
  it("reads when the item was made and last changed (contract 5: created, updated), and null when they are missing", () => {
    expect(readItem({ ...base, created: "2026-11-01T10:00:00.000Z", updated: "2026-11-02T11:00:00.000Z" })).toMatchObject({ created: "2026-11-01T10:00:00.000Z", updated: "2026-11-02T11:00:00.000Z" });
    expect(readItem({ ...base })).toMatchObject({ created: null, updated: null });
  });
  it("rejects anything that is not an item", () => {
    for (const bad of [null, [], "x", {}, { ...base, status: "weird" }, { ...base, version: "2" }, { ...base, dirty: 0 }, { ...base, contentMd: 5 }, { ...base, id: 3 }, { ...base, kind: "withdrawn" }, { ...base, revision: 0 }, { ...base, revision: 1.5 }, { ...base, revision: undefined }]) {
      expect(readItem(bad)).toBeNull();
    }
  });
  it("ignores a published block it cannot read", () => {
    expect(readItem({ ...base, published: { version: 1 } })?.published).toBeNull();
  });
});

describe("cursor walks", () => {
  it("follows the cursor to the end and stops at the page cap with complete: false", async () => {
    const { client, studio } = setup();
    for (let i = 0; i < 230; i++) studio.seed({ content_md: `n${i}` });
    const listed = await client.listItems();
    expect(listed.kind === "ok" && listed.value.items.length).toBe(230);
    expect(listed).toMatchObject({ value: { complete: true, unreadable: 0 } });
    // three requests of 100, each after the first carrying the cursor of the one before; never an offset
    const paths = studio.seen.filter((s) => s.path.startsWith("/api/items?")).map((s) => s.path);
    expect(paths).toHaveLength(3);
    expect(paths[0]).toBe("/api/items?limit=100");
    expect(paths.slice(1).every((p) => p.includes("cursor=") && !p.includes("offset"))).toBe(true);
  });

  it("starts again from page 1 when the Studio says the cursor expired, and never appends to the old pages", async () => {
    const { client, studio } = setup();
    for (let i = 0; i < 150; i++) studio.seed({ content_md: `n${i}` });
    // the first request is answered as it is; a new item appears just before the second (page 2 of 2)
    studio.onNext("GET", /^\/api\/items$/, () => undefined);
    studio.onNext("GET", /^\/api\/items$/, () => void studio.seed({ content_md: "arrived mid-walk" }));
    const listed = await client.listItems();
    // the walk was thrown away and read again from page 1, so the new item is in it exactly once
    expect(listed).toMatchObject({ kind: "ok", value: { complete: true } });
    const ids = listed.kind === "ok" ? listed.value.items.map((i) => i.id) : [];
    expect(ids).toHaveLength(151);
    expect(new Set(ids).size).toBe(151);
    expect(studio.seen.filter((s) => s.path.startsWith("/api/items?")).map((s) => s.path.includes("cursor="))).toEqual([false, true, false, true]);
  });

  it("gives up with a plain error when the list keeps changing", async () => {
    const { studio } = setup();
    for (let i = 0; i < 150; i++) studio.seed({ content_md: `n${i}` });
    // every follow-up page is preceded by a change, so both walks expire
    const original = studio.transport;
    let arrivals = 0;
    const flaky = (req: Parameters<typeof original>[0]) => {
      if (req.url.includes("cursor=")) studio.seed({ content_md: `again ${arrivals++}` });
      return original(req);
    };
    const address = studioAddress({ baseUrl: STUDIO_HOST, mount: "" });
    if (!address) throw new Error("address");
    const client = createStudioClient({ http: createStudioHttp({ transport: flaky, timers: idleTimers, address }), token: STUDIO_TOKEN });
    expect(await client.listItems()).toMatchObject({ kind: "error", status: 409 });
    expect(arrivals).toBe(2);
  });

  it("hides a mention with PATCH /mentions/{id}, and shows it again; a token without owner:manage is forbidden", async () => {
    const { client, studio } = setup();
    studio.mentions.push({ id: "m 1", target_item_id: "A", status: "verified", relation: null, hidden: false });
    expect(await client.hideMention("m 1", true)).toEqual({ kind: "ok", value: { hidden: true } });
    expect(studio.mentions[0]?.hidden).toBe(true);
    const listed = await client.listInboundMentions();
    expect(listed.kind === "ok" && listed.value.mentions.length).toBe(0); // the list the reader reads no longer holds it
    expect(await client.hideMention("m 1", false)).toEqual({ kind: "ok", value: { hidden: false } });
    expect(studio.mentions[0]?.hidden).toBe(false);
    studio.manage = false;
    expect((await client.hideMention("m 1", true)).kind).toBe("forbidden");
    expect(studio.mentions[0]?.hidden).toBe(false);
    studio.manage = true;
    expect((await client.hideMention("nope", true)).kind).toBe("not-found");
  });

  it("asks for one item's inbound mentions with targetItemId, so another item's rows are not read", async () => {
    const { client, studio } = setup();
    studio.mentions.push({ id: "m1", target_item_id: "A", status: "verified", relation: "stub", hidden: false }, { id: "m2", target_item_id: "B", status: "verified", relation: "transclusion", hidden: false });
    const got = await client.listInboundMentions(4, "A");
    expect(got.kind === "ok" && got.value.mentions.map((m) => m.id)).toEqual(["m1"]);
    expect(studio.seen.at(-1)?.path).toBe("/api/mentions?direction=inbound&targetItemId=A&limit=100");
    const all = await client.listInboundMentions();
    expect(all.kind === "ok" && all.value.mentions).toHaveLength(2);
  });

  it("the reader's list holds a mention that is still pending the Studio's check, not a failed, gone or hidden one (#422)", async () => {
    const { client, studio } = setup();
    studio.mentions.push(
      { id: "m1", target_item_id: "A", status: "verified", relation: "stub", hidden: false },
      { id: "m2", target_item_id: "A", status: "pending", relation: "transclusion", hidden: false },
      { id: "m3", target_item_id: "A", status: "failed", relation: "stub", hidden: false },
      { id: "m4", target_item_id: "A", status: "gone", relation: "stub", hidden: false },
      { id: "m5", target_item_id: "A", status: "pending", relation: "stub", hidden: true },
    );
    const got = await client.listInboundMentions();
    expect(got.kind === "ok" && got.value.mentions.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("counts a mention only when it is verified, visible, and for this item; asks for this item's rows", async () => {
    const { client, studio } = setup();
    studio.mentions.push(
      { id: "m1", target_item_id: "A", status: "verified", relation: "transclusion", hidden: false },
      { id: "m2", target_item_id: "A", status: "pending", relation: null, hidden: false },
      { id: "m3", target_item_id: "A", status: "verified", relation: null, hidden: true },
      { id: "m4", target_item_id: "B", status: "verified", relation: null, hidden: false },
    );
    expect(await client.countMentions("A")).toEqual({ kind: "ok", value: { count: 1, complete: true } });
    expect(studio.seen.at(-1)?.path).toBe("/api/mentions?direction=inbound&targetItemId=A&limit=100");
  });

  it("#265: reads which quotes of a thread have a newer version, dropping rows it does not know", async () => {
    const { client, studio } = setup();
    studio.freshness.set("T", { id: "T", version: 2, dirty: false, stale: 1, blocking: 0, behind: 1, quotes: [{ id: "a", origin: "https://x.example", baked: 1, held: 2, live: 2, partial: false, status: "refreshable" }, { id: "b", baked: 1, held: 1, live: 1, partial: false, status: "current" }, { id: "c", status: "from-the-future" }] });
    expect(await client.itemFreshness("T")).toEqual({ kind: "ok", value: { stale: 1, quotes: [{ id: "a", origin: "https://x.example", status: "refreshable" }, { id: "b", origin: null, status: "current" }] } });
    expect(studio.seen.at(-1)?.path).toBe("/api/items/T/freshness");
    expect((await client.itemFreshness("none")).kind).toBe("not-found");
  });

  it("lists the owner's members of a hopper from the memberships route", async () => {
    const { client, studio } = setup();
    const a = studio.seed({ content_md: "a" });
    const hopper = studio.addHopper("Reading");
    hopper.members.add(a.id);
    expect(await client.hopperMembers(hopper.id)).toEqual({ kind: "ok", value: { ids: [a.id], complete: true } });
    expect(studio.seen.at(-1)?.path).toBe(`/api/hoppers/${hopper.id}/memberships?limit=100`);
    expect(await client.listHoppers()).toMatchObject({ kind: "ok", value: [{ id: hopper.id, name: "Reading" }] });
  });

  it("#264: puts a post of a followed blyg into a hopper and takes it out, and says whether a hopper holds it", async () => {
    const { client, studio } = setup();
    const imported = studio.importItem({ subscription_id: "s1", remote_id: "r1", content_md: "x" });
    const hopper = studio.addHopper("Reading");
    expect(await client.hopperHolds(hopper.id, "s1", "r1")).toEqual({ kind: "ok", value: { held: false, complete: true } });
    expect((await client.addToHopper(hopper.id, imported.remote_id, "s1")).kind).toBe("ok");
    expect(studio.seen.at(-1)).toMatchObject({ method: "PUT", path: `/api/hoppers/${hopper.id}/items/s1/r1` });
    expect(await client.hopperHolds(hopper.id, "s1", "r1")).toEqual({ kind: "ok", value: { held: true, complete: true } });
    expect(await client.hopperHolds(hopper.id, "s2", "r1")).toEqual({ kind: "ok", value: { held: false, complete: true } });
    expect(await client.hopperMembers(hopper.id)).toEqual({ kind: "ok", value: { ids: [], complete: true } }); // own items only
    expect((await client.removeFromHopper(hopper.id, "r1", "s1")).kind).toBe("ok");
    expect(await client.hopperHolds(hopper.id, "s1", "r1")).toEqual({ kind: "ok", value: { held: false, complete: true } });
  });

  it("#266: lists the versions of an imported post and reads one", async () => {
    const { client, studio } = setup();
    studio.importItem({ subscription_id: "s1", remote_id: "r1", content_md: "one two three", version: 3, history: [{ version: 1, content_md: "one two" }, { version: 2, content_md: "one two three", note: "added three" }] });
    const got = await client.importedHistory("s1", "r1");
    expect(got.kind === "ok" && got.value).toMatchObject({ current: 3, withdrawn: false });
    expect(got.kind === "ok" && got.value.entries.map((e) => [e.version, e.note])).toEqual([[3, null], [2, "added three"], [1, null]]);
    expect(await client.importedVersion("s1", "r1", 2)).toEqual({ kind: "ok", value: { version: 2, contentMd: "one two three", note: "added three" } });
    expect((await client.importedVersion("s1", "r1", 9)).kind).toBe("not-found");
  });

  it("#268: lists the published versions of an own item with their text, newest first", async () => {
    const { client, studio } = setup();
    const item = studio.seed({ content_md: "v2 text", version: 2, status: "public", versions: [{ version: 1, content_md: "v1 text", content_html: "<p>v1 text</p>", content_hash: "h1", published_at: "2026-12-01T10:00:00Z", note: "first" }, { version: 2, content_md: "v2 text", content_html: "<p>v2 text</p>", content_hash: "h2", published_at: "2026-12-02T10:00:00Z", note: null }] });
    const got = await client.listItemVersions(item.id);
    expect(got).toEqual({ kind: "ok", value: { complete: true, versions: [{ version: 2, publishedAt: "2026-12-02T10:00:00Z", note: null, contentMd: "v2 text", withdrawn: false }, { version: 1, publishedAt: "2026-12-01T10:00:00Z", note: "first", contentMd: "v1 text", withdrawn: false }] } });
    expect((await client.listItemVersions("nope")).kind).toBe("not-found");
  });

  it("says when the membership walk was cut off at its page cap, instead of passing a partial list off as the whole (review P6)", async () => {
    const { client, studio } = setup();
    const hopper = studio.addHopper("Big");
    for (let i = 0; i < 1005; i++) hopper.members.add(`m${i}`);
    const got = await client.hopperMembers(hopper.id);
    expect(got.kind).toBe("ok");
    if (got.kind === "ok") {
      expect(got.value.complete).toBe(false);
      expect(got.value.ids).toHaveLength(1000);
    }
  });
});

describe("the contract gate", () => {
  it("lets contract 5 through, and asks only once per session", async () => {
    const { client, studio } = setup();
    await client.countItems();
    await client.countItems();
    expect(studio.seen.filter((s) => s.path === "/api/capabilities")).toHaveLength(1);
  });

  it("accepts a higher minor of contract 5", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "5.9.0";
    expect((await client.countItems()).kind).toBe("ok");
  });

  it("refuses every call, with nothing sent but the capabilities question, for an older contract", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "4.0.0";
    const refused = await client.createItem({ kind: "fragment", contentMd: "x" });
    expect(refused).toMatchObject({ kind: "incompatible", which: "studio-older" });
    expect(refused.kind === "incompatible" && refused.message).toContain("0.51.0");
    expect((await client.getItem("a0000000000000000000000001")).kind).toBe("incompatible");
    expect(studio.seen.map((s) => s.path)).toEqual(["/api/capabilities"]);
  });

  it("treats a Studio with no /capabilities (before 0.49.7) as an older contract", async () => {
    const { client, studio } = setup();
    studio.contractVersion = null;
    expect(await client.publish("a0000000000000000000000001", undefined, 1)).toMatchObject({ kind: "incompatible", which: "studio-older" });
    expect(studio.writes()).toEqual([]);
  });

  it("refuses a major the plugin has not seen (7) with 'update the plugin'", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "8.0.0";
    const refused = await client.countItems();
    expect(refused).toMatchObject({ kind: "incompatible", which: "plugin-older" });
    expect(refused.kind === "incompatible" && refused.message).toContain("Update the plugin");
  });

  it("a bad token is the token's problem, not a contract problem, and is not remembered", async () => {
    const studio = new FakeStudio();
    const address = studioAddress({ baseUrl: STUDIO_HOST, mount: "" })!;
    const cache = createContractCache();
    const client = createStudioClient({ http: createStudioHttp({ transport: studio.transport, timers: idleTimers, address }), token: "wrong", gate: cache });
    expect((await client.countItems()).kind).toBe("unauthorized");
    expect(cache.get()).toBeUndefined();
  });

  it("keeps one verdict per Studio address in a shared store", () => {
    const store = new Map<string, ContractVerdict>();
    const a = contractCacheFor(store, "https://a.test/api");
    const b = contractCacheFor(store, "https://b.test/api");
    a.set({ kind: "ok", contract: "5.2.0", major: 5, newerMinor: false, operations: null });
    expect(b.get()).toBeUndefined();
    a.set(undefined);
    expect(a.get()).toBeUndefined();
  });
});

describe("studio client: contract 7 (Studio 0.73.0 and 0.73.1)", () => {
  it.each(["7.0.0", "7.1.0"])("contract %s is accepted: reads work, nothing is refused by the gate", async (v) => {
    const { client, studio } = setup();
    studio.contractVersion = v;
    const item = studio.seed({ content_md: "x" });
    expect((await client.getItem(item.id)).kind).toBe("ok");
  });

  it("a publish names visibility public from contract 7 (a Studio whose default is private would otherwise publish privately), and not before", async () => {
    for (const [v, expected] of [["7.1.0", true], ["7.0.0", true], ["6.4.0", false], ["5.14.0", false], ["5.2.0", false]] as const) {
      const { client, studio } = setup();
      studio.contractVersion = v;
      const item = studio.seed({ content_md: "x" });
      expect((await client.publish(item.id, undefined, item.revision)).kind, v).toBe("ok");
      const sent = studio.writes().find((w) => w.path.endsWith("/publish"))?.body as Record<string, unknown>;
      expect("visibility" in sent, v).toBe(expected);
      if (expected) expect(sent.visibility).toBe("public");
    }
  });

  it("a private item (status private) is refused with a clear message: it is not published, edited or withdrawn from here", async () => {
    const { client, studio } = setup();
    studio.contractVersion = "7.1.0";
    const item = studio.seed({ content_md: "x", status: "private" });
    const got = await client.getItem(item.id);
    expect(got).toMatchObject({ kind: "rejected" });
    expect(got.kind === "rejected" && got.message).toContain("private");
    expect(studio.writes()).toEqual([]);
  });
});
