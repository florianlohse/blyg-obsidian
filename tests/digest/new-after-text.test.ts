process.env.TZ = "Europe/Berlin";
import { describe, expect, it } from "vitest";
import { Editions, cachedStories, keptStories, rememberWrite } from "../../src/digest/editionHost";
import { emptyStore, writeDigest, type LlmDeps, type LlmStore } from "../../src/digest/llm";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";

// "New" means first seen after the story's text was written (2/3 follow-ups, item 1): only a member whose first-seen time in the edition's record is later than the write time of the saved
// text is new. It makes the story eligible for a rewrite and counts in "+N new posts". Members that predate the text join the story silently. Fixtures are invented.
const T0 = new Date(2030, 2, 12, 7, 5).getTime();
const H = 3600_000;
let counter = 0;
const post = (text: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `p${String(++counter).padStart(25, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(T0 + 600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>${text}</p>`, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const wrap = (text: string): RawResponse => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 } }) });

function rig() {
  let text: string | null = null;
  let now = T0 + H;
  let aiNow = T0 + 2 * H;
  const sent: RawRequest[] = [];
  let st: LlmStore = emptyStore();
  const ed = new Editions({ read: async () => (text ? (JSON.parse(text) as unknown) : null), write: async (t) => void (text = t), now: () => now, time: () => "07:00" });
  const deps: LlmDeps = {
    settings: () => ({ endpoint: "https://api.example.com/", model: "test-model" }),
    transport: async (r) => {
      sent.push(r);
      const content = (JSON.parse(r.body ?? "") as { messages: Array<{ content: string }> }).messages[0]?.content ?? "";
      const ids = [...content.matchAll(/<cluster id="(\d+)">/g)].map((m) => Number(m[1]));
      return wrap(JSON.stringify({ clusters: ids.map((id) => ({ id, headline: `Headline ${id}`, summary: `Summary ${id}.` })) }));
    },
    getKey: () => "sk-test-0123456789abcdefghijklmnop",
    confirm: async () => true,
    askConsent: async () => true,
    load: async () => structuredClone(st),
    save: async (s) => void (st = structuredClone(s)),
    now: () => aiNow,
  };
  return { ed, deps, sent, setNow: (t: number) => (now = t), setAiNow: (t: number) => (aiNow = t) };
}

const lead = (): ReadingPost => post("Harbour lantern tide notes about the long walk home today.");
const reply = (to: ReadingPost, text: string, over: Partial<ReadingPost> = {}): ReadingPost => post(text, { isReply: true, stubTarget: { origin: "https://one.example.com/", id: to.remoteId }, authorName: "Bo", ...over });

describe("new = first seen after the text", () => {
  it("(a) a member that was already known before the text was written (held here only now) is not new: no rewrite, no marker", async () => {
    const t = rig();
    const a = lead();
    const b = reply(a, "Reply one: yes, the harbour lantern tide.");
    const c = reply(a, "Reply two: the lantern at the harbour again.");
    const info = await t.ed.open([a, b, c]); // all three first seen at T0 + 1 h
    const o = await writeDigest(t.deps, info.grouped.clusters); // the text is written at T0 + 2 h
    await rememberWrite(t.deps, t.ed, info.id, info.grouped.clusters, o);
    // the text was written on a device that held only two of them
    await t.ed.update(info.id, (r) => ({ ...r, stories: r.stories.map((s) => ({ ...s, textPosts: s.posts.filter((p) => p !== c.remoteId) })) }));
    const again = await t.ed.open([a, b, c]);
    const rec = await t.ed.current();
    if (!rec) throw new Error("no record");
    const texts = await cachedStories(t.deps, rec, again.grouped.clusters);
    expect(texts[0]?.fresh).toEqual([]);
    expect((await keptStories(t.deps, rec, again.grouped.clusters)).has(0)).toBe(true);
    t.sent.length = 0;
    const kept = await keptStories(t.deps, rec, again.grouped.clusters);
    await writeDigest(t.deps, again.grouped.clusters, { keep: kept });
    expect(t.sent).toHaveLength(0); // no request
  });

  it("(b) a member first seen after the text is new: marker and rewrite; a text with no usable time treats every member as older", async () => {
    const t = rig();
    const a = lead();
    const b = reply(a, "Reply one: yes, the harbour lantern tide.");
    const info = await t.ed.open([a, b]);
    const o = await writeDigest(t.deps, info.grouped.clusters);
    await rememberWrite(t.deps, t.ed, info.id, info.grouped.clusters, o);
    t.setNow(T0 + 3 * H); // after the text (T0 + 2 h)
    const c = reply(a, "Reply two: the lantern at the harbour again.", { observedAt: new Date(T0 + 3 * H).toISOString() });
    const again = await t.ed.open([a, b, c]);
    const rec = await t.ed.current();
    if (!rec) throw new Error("no record");
    const texts = await cachedStories(t.deps, rec, again.grouped.clusters);
    expect(texts[0]?.fresh).toEqual([c.remoteId]);
    expect((await keptStories(t.deps, rec, again.grouped.clusters)).has(0)).toBe(false); // eligible for a rewrite
    // the same story, the text's time unusable (0): every member counts as older
    const bad: typeof t.deps = { ...t.deps, load: async () => { const s = await t.deps.load(); for (const e of Object.values(s.entries)) e.at = 0; return s; } };
    const old = await cachedStories(bad, rec, again.grouped.clusters);
    expect(old[0]?.fresh).toEqual([]);
  });
});
