// The digest's event log ("Show what the digest sent"): what a run records about the section pass and what became of every proposed group, so a problem can be reported by pasting
// the text. Never the key, never post text. Fake transport, corpus editions.
process.env.TZ = "Europe/Berlin";
import { describe, expect, it, vi } from "vitest";
import { clusterPosts, type Cluster } from "../../src/digest/cluster";
import { BODIES_KEPT, clearBodies, emptyStore, LOG_LINE_MAX, parseStore, writeDigest, type LlmDeps, type LlmStore } from "../../src/digest/llm";
import { LOG_ANSWER_CHARS, runSectionPass } from "../../src/digest/sectionPass";
import { singleOf } from "../../src/digest/sections";
import { trailText } from "../../src/digest/trailText";
import type { RawRequest } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";
import { loadEdition, postsOf } from "./corpus";

vi.mock("obsidian", () => ({ ItemView: class {} }));

const KEY = "sk-test-0123456789abcdefghijklmnop";
const NOW = Date.parse("2030-03-12T12:00:00Z");
const settings = { endpoint: "https://api.example.com/", model: "claude-haiku-5-5" };
const wrap = (text: string, status = 200): { status: number; headers: Record<string, string>; text: string } => ({ status, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 } }) });

function inputs(name: string) {
  const e = loadEdition(name);
  const clusters = clusterPosts(postsOf(e)).map((c, i): Cluster => ({ ...c, id: `s${i + 1}` }));
  const stories = clusters.filter((c) => c.posts.length > 1);
  const singles = clusters.filter((c) => c.posts.length === 1).map((c) => c.posts[0] as ReadingPost).sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  return { e, clusters, singles, written: stories.map((c) => ({ headline: c.headline, summary: "A summary." })) };
}
const pos = (singles: readonly ReadingPost[], ids: readonly string[]): number[] => ids.map((id) => singles.findIndex((p) => p.remoteId === id) + 1);

/** A model answer for mixed-001 with the given groups per section, every post in some section. */
function answer(i: ReturnType<typeof inputs>, groups: { climate?: unknown; life?: unknown; extra?: string } = {}): string {
  const rest = i.singles.map((p) => p.remoteId).filter((x) => !["gauge-1", "gauge-2", "gauge-3", "heatpump", "gauge-jonas", "server-1", "server-2", "server-3", "rss"].includes(x));
  return JSON.stringify({ sections: [
    { name: "Transport", stories: [1], posts: [] },
    { name: "Climate", stories: [], posts: pos(i.singles, ["gauge-1", "gauge-2", "gauge-3", "heatpump", "gauge-jonas"]), ...(groups.climate ? { groups: groups.climate } : {}), ...(groups.extra ? { about: groups.extra } : {}) },
    { name: "Tech", stories: [], posts: pos(i.singles, ["server-1", "server-2", "server-3", "rss"]) },
    { name: "Life", stories: [], posts: pos(i.singles, rest), ...(groups.life ? { groups: groups.life } : {}) },
  ] });
}
const run = (i: ReturnType<typeof inputs>, text: string, status = 200) =>
  runSectionPass({ transport: async () => wrap(text, status), now: () => NOW }, settings, KEY, emptyStore(), "claude-haiku-5-5", i.written, { singles: i.singles.map(singleOf), existing: null, resort: false });

describe("the section pass's event log", () => {
  const i = inputs("mixed-001");
  const gauge = [...pos(i.singles, ["gauge-1", "gauge-2", "gauge-3"])];

  it("records the plan, the request, the author identities, the answer and the verdict of a group", async () => {
    const r = await run(i, answer(i, { climate: [{ posts: gauge, line: "Maya on the pier gauge" }] }));
    const text = r.log.join("\n");
    expect(text).toMatch(/sections: first write; 1 stories, 14 single posts/);
    expect(text).toMatch(/plan: 1 request: full \(1 stories, 14 singles\)/);
    expect(text).toMatch(/request 1: HTTP 200, 150 tokens, stop reason "end_turn"/);
    expect(text).toMatch(/Maya Okafor: 4 posts, 0 without an author name, 1 identity/);
    expect(text).toMatch(/Sam Lee: 3 posts, 0 without an author name, 2 identities/); // the display-name collision shows
    expect(text).toMatch(/answer: \{"sections":/);
    expect(text).toMatch(/group line proposed \(3 listed, posts [\d,]+, section Climate\): accepted · "Maya on the pier gauge"/);
    expect(text).toMatch(/sections read: Transport .*Climate \(0 stories, 5 singles, 1 group line\)/);
    expect(text).toMatch(/groups: Climate: Maya Okafor, 4 posts, with a line; Tech: Lena Voss, 3 posts, no line/);
    expect(text).toMatch(/result: 4 sections, 2 groups after 1 request/);
  });
  it("says when a group's members were added to its section", async () => {
    const m = pos(i.singles, ["gauge-1", "gauge-2", "gauge-3"]);
    const rest = i.singles.map((p) => p.remoteId).filter((x) => !["gauge-1", "gauge-2", "gauge-3", "server-1", "server-2", "server-3", "rss"].includes(x));
    const text = JSON.stringify({ sections: [
      { name: "Transport", stories: [1], posts: [] },
      { name: "Climate", stories: [], posts: pos(i.singles, rest.slice(0, 2)), groups: [{ posts: m, line: "Maya on the pier gauge" }] },
      { name: "Tech", stories: [], posts: pos(i.singles, ["server-1", "server-2", "server-3", "rss"]) },
      { name: "Life", stories: [], posts: pos(i.singles, rest.slice(2)) },
    ] });
    const r = await run(i, text);
    expect(r.log.join("\n")).toMatch(/group line proposed \(3 listed, posts [\d,]+, section Climate, 3 not listed under the section's posts and added to it\): accepted/);
    expect((r.sections ?? []).find((s) => s.name === "Climate")?.groups).toHaveLength(1);
  });
  it("says why a group was refused, and when the answer holds no groups at all", async () => {
    const sam = pos(i.singles, ["sam-bread-1", "sam-bread-2", "sam-run"]);
    const r = await run(i, answer(i, { life: [{ posts: sam, line: "Sam on bread and running" }], climate: [{ posts: gauge.slice(0, 2), line: "two only" }, { posts: [...gauge.slice(0, 2), ...pos(i.singles, ["server-1"])], line: "across sections" }] }));
    const t = r.log.join("\n");
    expect(t).toMatch(/not all by one author identity/);
    expect(t).toMatch(/only 2 usable post numbers \(at least 3 needed\)/);
    expect(t).toMatch(/members are not all in one section/);
    expect((await run(i, answer(i))).log.join("\n")).toMatch(/the answer holds no groups key at all/);
  });
  it("says when a post names no author, and that its blyg stands in as the identity (edge-004)", async () => {
    const e = inputs("edge-004");
    const notes = pos(e.singles, ["note-1", "note-2", "note-3"]);
    const text = JSON.stringify({ sections: [
      { name: "Local", stories: [1], posts: [] },
      { name: "Home", stories: [], posts: notes, groups: [{ posts: notes, line: "Notes to self" }] },
      { name: "Life", stories: [], posts: pos(e.singles, e.singles.map((p) => p.remoteId).filter((id) => !id.startsWith("note"))) },
    ] });
    const r = await run(e, text);
    // The page shows the blyg's title where no author is named; the log says so, and that the three posts are one identity (the blyg), so the group forms.
    expect(r.log.join("\n")).toMatch(/authors with two or more single posts in this request: The notes blyg: 3 posts, 3 without an author name, 1 identity/);
    expect(r.log.join("\n")).toMatch(/group line proposed \(3 listed, posts [\d,]+, section Home\): accepted · "Notes to self"/);
    expect(r.log.join("\n")).toMatch(/groups: Home: The notes blyg, 3 posts, with a line/);
  });
  describe("a request that gets no answer (dropped connection, network change)", () => {
    const flaky = (script: Array<string | { status: number }>) => { // the string "drop" stands for a rejected request, any other string is the model's answer
      const calls: RawRequest[] = [];
      const waits: number[] = [];
      const transport = async (r: RawRequest) => {
        calls.push(r);
        const next = script.shift();
        if (next === undefined) throw new Error("script ran out");
        if (next === "drop") throw new Error(`socket hang up (${KEY})`);
        return typeof next === "string" ? wrap(next) : { status: next.status, headers: {}, text: "{}" };
      };
      const go = (inp: ReturnType<typeof inputs>) => runSectionPass({ transport, now: () => NOW, sleep: async (ms) => { waits.push(ms); } }, settings, KEY, emptyStore(), "claude-haiku-5-5", inp.written, { singles: inp.singles.map(singleOf), existing: null, resort: false });
      return { calls, waits, go };
    };

    it("is sent once more after a wait; the answer of the second try is used, the log says what happened, and the request is listed once", async () => {
      const f = flaky(["drop", answer(i)]);
      const r = await f.go(i);
      expect(f.calls).toHaveLength(2);
      expect(f.calls[1]?.body).toBe(f.calls[0]?.body);
      expect(f.waits).toEqual([4000]);
      expect(r.bodies).toHaveLength(1); // "show what the digest sent" does not list the same request twice
      expect(r.sections?.length).toBeGreaterThanOrEqual(3);
      expect(r.note).toBe(""); // a retry that worked is not an error
      const t = r.log.join("\n");
      expect(t).toMatch(/request 1: no answer \(socket hang up \(.*\)\); trying once more in 4 s/);
      expect(t).toMatch(/request 1: HTTP 200/);
      expect(t).not.toContain(KEY);
      expect(t).toMatch(/result: 4 sections/);
    });

    it("fails as offline after the second try too, says so, and keeps the old placement or the front page", async () => {
      const f = flaky(["drop", "drop"]);
      const r = await f.go(i);
      expect(f.calls).toHaveLength(2);
      expect(r.sections).toBeNull();
      expect(r.note).toMatch(/Sections could not be made: The provider could not be reached, also on a second try\. Are you offline\? Tried 1 request; a request that got no answer was sent a second time\. Showing the front page\./);
      expect(r.log.join("\n")).toMatch(/no answer the second time either/);
    });

    it.each([401, 429, 500, 529])("an answer with status %i is not sent again", async (status) => {
      const f = flaky([{ status }, answer(i)]);
      const r = await f.go(i);
      expect(f.calls).toHaveLength(1);
      expect(f.waits).toEqual([]);
      expect(r.note).not.toMatch(/second time/);
    });

    it("a later batch that drops once is retried on its own; earlier batches are not sent again", async () => {
      const big = inputs("large-002");
      const calls: RawRequest[] = []; // request 1 answers, request 2 drops once and then answers
      const answerFor = (c: string): string => {
        const ids = [...c.matchAll(/<post id="(\d+)"/g)].map((m) => Number(m[1]));
        const stories = [...c.matchAll(/<story id="(\d+)"/g)].map((m) => Number(m[1]));
        return JSON.stringify({ sections: [{ name: "A", stories, posts: ids.filter((_, k) => k % 3 === 0) }, { name: "B", stories: [], posts: ids.filter((_, k) => k % 3 === 1) }, { name: "C", stories: [], posts: ids.filter((_, k) => k % 3 === 2) }] });
      };
      let n = 0;
      const transport = async (r: RawRequest) => {
        calls.push(r);
        n++;
        if (n === 2) throw new Error("network changed"); // the second request's first try
        return wrap(answerFor((JSON.parse(r.body ?? "{}") as { messages: Array<{ content: string }> }).messages[0]?.content ?? ""));
      };
      const r = await runSectionPass({ transport, now: () => NOW, sleep: async () => undefined }, settings, KEY, emptyStore(), "claude-haiku-5-5", big.written, { singles: big.singles.map(singleOf), existing: null, resort: false });
      expect(calls).toHaveLength(3); // request 1, request 2 (dropped), request 2 again
      expect(r.bodies).toHaveLength(2);
      const placed = (r.sections ?? []).flatMap((s) => s.posts ?? []);
      expect(new Set(placed).size).toBe(big.singles.length); // every single is placed once
      expect(r.log.join("\n")).toMatch(/request 2: no answer \(network changed\); trying once more/);
    });
  });

  it("records an unusable answer and a refused request", async () => {
    expect((await run(i, "not json at all")).log.join("\n")).toMatch(/the answer could not be used \(.*\); (trying again|this batch is skipped)/);
    const refused = await runSectionPass({ transport: async () => ({ status: 429, headers: {}, text: "{}" }), now: () => NOW }, settings, KEY, emptyStore(), "claude-haiku-5-5", i.written, { singles: i.singles.map(singleOf), existing: null, resort: false });
    expect(refused.log.join("\n")).toMatch(/request 1: HTTP 429, refused:/);
  });
  it("never holds the key or the text of a post, and keeps at most LOG_ANSWER_CHARS of an answer", async () => {
    const r = await run(i, answer(i, { extra: `${KEY} ${"x".repeat(LOG_ANSWER_CHARS * 2)}` }));
    const text = r.log.join("\n");
    expect(text).not.toContain(KEY);
    for (const p of i.singles) expect(text).not.toContain(p.contentHtml.replace(/<[^>]+>/g, "").slice(0, 40));
    const line = r.log.find((l) => / answer/.test(l)) ?? "";
    expect(line).toMatch(new RegExp(`first ${LOG_ANSWER_CHARS} of \\d+ characters`));
    expect(line.length).toBeLessThanOrEqual(LOG_ANSWER_CHARS + 120);
  });
  it("a re-sort says so; a request-free run says why", async () => {
    const st = emptyStore();
    const spec = { singles: i.singles.map(singleOf), existing: null, resort: true };
    const r = await runSectionPass({ transport: async () => wrap(answer(i)), now: () => NOW }, settings, KEY, st, "claude-haiku-5-5", i.written, spec);
    expect(r.log.join("\n")).toMatch(/re-sort of everything/);
    const tiny = await runSectionPass({ transport: async () => wrap("{}"), now: () => NOW }, settings, KEY, emptyStore(), "claude-haiku-5-5", [], { singles: [], existing: null, resort: false });
    expect(tiny.log.join("\n")).toMatch(/no request needed/);
  });
});

describe("the event log in the trail", () => {
  const i = inputs("mixed-001");
  const mkDeps = (sent: RawRequest[]): { deps: LlmDeps; store: () => LlmStore } => {
    let store: LlmStore = emptyStore();
    const deps: LlmDeps = {
      settings: () => settings,
      transport: async (r) => {
        sent.push(r);
        const c = (JSON.parse(r.body ?? "") as { messages: Array<{ content: string }> }).messages[0]?.content ?? "";
        if (c.includes("<cluster id=")) return wrap(JSON.stringify({ clusters: [...c.matchAll(/<cluster id="(\d+)"/g)].map((m) => ({ id: Number(m[1]), headline: `Headline ${m[1]}`, summary: "A summary." })) }));
        return wrap(answer(i, { climate: [{ posts: pos(i.singles, ["gauge-1", "gauge-2", "gauge-3"]), line: "Maya on the pier gauge" }] }));
      },
      getKey: () => KEY,
      confirm: async () => true,
      askConsent: async () => true,
      load: async () => structuredClone(store),
      save: async (s) => void (store = structuredClone(s)),
      now: () => NOW,
    };
    return { deps, store: () => store };
  };
  const write = (h: ReturnType<typeof mkDeps>, resort = true) => writeDigest(h.deps, i.clusters.filter((c) => c.posts.length > 1), { singles: i.singles, resort });

  it("a run's record holds the log; Show what the digest sent prints it before the requests", async () => {
    const h = mkDeps([]);
    expect((await write(h)).status).toBe("ok");
    const rec = h.store().trail[0];
    expect(rec?.log?.[0]).toMatch(/re-sort: 1 stories, 14 single posts; stories still to write: 1; sections request needed: yes; model claude-haiku-5-5/);
    expect(rec?.log?.some((l) => /sending: 2 requests planned/.test(l))).toBe(true);
    expect(rec?.log?.some((l) => /group line proposed .*accepted/.test(l))).toBe(true);
    expect(rec?.log?.at(-1)).toMatch(/done: \d+ tokens/);
    const text = trailText(h.store());
    expect(text).toContain("event log:");
    expect(text.indexOf("event log:")).toBeLessThan(text.indexOf("request 1 as sent:"));
    expect(text).not.toContain(KEY);
  });
  it("only the newest BODIES_KEPT runs keep a log, like the request texts; Clear removes them all", async () => {
    const h = mkDeps([]);
    for (let k = 0; k < BODIES_KEPT + 2; k++) await write(h);
    const trail = h.store().trail;
    expect(trail.filter((t) => t.log).length).toBe(BODIES_KEPT);
    expect(trail.slice(BODIES_KEPT).every((t) => t.log === undefined && t.bodies === undefined)).toBe(true);
    const cleared = h.store();
    clearBodies(cleared);
    expect(cleared.trail.every((t) => t.log === undefined && t.bodies === undefined)).toBe(true);
  });
  it("a stored log is read back defensively: strings only, capped lines and length", () => {
    const rec = { at: 1, model: "m", host: "h", status: "sent", postIds: [], clusters: 0, chars: 0, log: ["ok", 5, null, "y".repeat(LOG_LINE_MAX + 50), ...Array.from({ length: 300 }, (_, k) => `l${k}`)] };
    const got = parseStore({ v: 1, entries: {}, trail: [rec], sections: {} }).trail[0]?.log ?? [];
    expect(got[0]).toBe("ok");
    expect(got).toHaveLength(200);
    expect(got.every((l) => typeof l === "string" && l.length <= LOG_LINE_MAX)).toBe(true);
    expect(parseStore({ v: 1, entries: {}, trail: [{ ...rec, log: "nope" }], sections: {} }).trail[0]?.log).toBeUndefined();
  });
});
