// Same-author groups inside a section (the section pass's optional `groups`): the strict reading, the pass end to end on corpus editions, the batch boundary, late posts, the saved record,
// sync and the arrangement score. Fake transport, invented data (tests/fixtures/digest).
process.env.TZ = "Europe/Berlin";
import { describe, expect, it, vi } from "vitest";
import { clusterPosts, type Cluster } from "../../src/digest/cluster";
import type { EditionRec } from "../../src/digest/edition";
import { emptyStore } from "../../src/digest/llm";
import { runSectionPass } from "../../src/digest/sectionPass";
import { existingSections, recordSections, withPostSections } from "../../src/digest/sectionRecord";
import { MIN_GROUP, parseSectionsCache, readPlacement, SECTIONS_ASSIGN_PROMPT, SECTIONS_SYSTEM_PROMPT, singleOf, type Section, type SectionSingle } from "../../src/digest/sections";
import { applyChange, emptyState, projectEdition } from "../../src/digest/sync/state";
import { parseEditions } from "../../src/digest/edition";
import type { RawRequest } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";
import { loadEdition, postsOf, type CorpusEdition } from "./corpus";
import { scoreArrangement, type Arrangement } from "./corpusScore";

vi.mock("obsidian", () => ({ ItemView: class {} }));

const NOW = Date.parse("2030-03-12T12:00:00Z");
const wrap = (text: string): { status: number; headers: Record<string, string>; text: string } => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 } }) });
const contentOf = (r: RawRequest): string => (JSON.parse(r.body ?? "") as { messages: Array<{ content: string }> }).messages[0]?.content ?? "";
const settings = { endpoint: "https://api.example.com/", model: "claude-haiku-5-5" };

/** An edition as the pass sees it: its stories (clusters, with ids), the written stories, and its singles newest first. */
function inputs(e: CorpusEdition, upTo: 1 | 2 = 2) {
  const posts = postsOf(e, { upTo });
  const clusters = clusterPosts(posts).map((c, i): Cluster => ({ ...c, id: `s${i + 1}` }));
  const stories = clusters.filter((c) => c.posts.length > 1);
  const singles = clusters.filter((c) => c.posts.length === 1).map((c) => c.posts[0] as ReadingPost).sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  return { posts, stories, singles, written: stories.map((c) => ({ headline: c.headline, summary: "A summary." })) };
}
const pos = (singles: readonly ReadingPost[], ids: readonly string[]): number[] => ids.map((id) => singles.findIndex((p) => p.remoteId === id) + 1);

describe("reading groups from an answer (mixed-001)", () => {
  const e = loadEdition("mixed-001");
  const { singles } = inputs(e);
  const ss: SectionSingle[] = singles.map(singleOf);
  const gauge = ["gauge-1", "gauge-2", "gauge-3"];
  const server = ["server-1", "server-2", "server-3"];
  const sam = ["sam-bread-1", "sam-bread-2", "sam-run"];
  const answer = (groups: Record<string, unknown>) => {
    const rest = singles.map((p) => p.remoteId).filter((id) => ![...gauge, "heatpump", "gauge-jonas", ...server, "rss"].includes(id));
    return JSON.stringify({
      sections: [
        { name: "Transport", stories: [1], posts: [] },
        { name: "Climate", stories: [], posts: pos(singles, [...gauge, "heatpump", "gauge-jonas"]), ...(groups.climate ? { groups: groups.climate } : {}) },
        { name: "Tech", stories: [], posts: pos(singles, [...server, "rss"]), ...(groups.tech ? { groups: groups.tech } : {}) },
        { name: "Life", stories: [], posts: pos(singles, rest), ...(groups.life ? { groups: groups.life } : {}) },
      ],
    });
  };
  const read = (groups: Record<string, unknown>) => readPlacement(wrap(answer(groups)).text, 1, singles.length, undefined, ss.map((s) => s.author), ss.map((s) => s.key));
  const groupsOf = (groups: Record<string, unknown>) => read(groups).flatMap((p) => (p.groups ?? []).map((g) => ({ section: p.name, ...g })));

  it("accepts a group of one author's related posts and keeps the rest single", () => {
    const g = groupsOf({ climate: [{ posts: pos(singles, gauge), line: "Maya on the pier gauge" }], tech: [{ posts: pos(singles, server), line: "Lena rebuilding her server" }] });
    expect(g.map((x) => [x.section, x.singles.length])).toEqual([["Climate", 3], ["Tech", 3]]);
    expect(g[0]?.singles).toEqual(pos(singles, gauge).map((n) => n - 1).sort((a, b) => a - b));
    const climate = read({ climate: [{ posts: pos(singles, gauge), line: "x y" }] }).find((p) => p.name === "Climate");
    expect(climate?.singles).toHaveLength(5); // every post is still in the section: grouping moves nothing
  });
  it("an answer with no groups key (every answer before this) reads exactly as it did", () => {
    expect(read({}).every((p) => p.groups === undefined)).toBe(true);
  });
  it("refuses a display name shared by two blygs: identity comes from item metadata", () => {
    expect(groupsOf({ life: [{ posts: pos(singles, sam), line: "Sam on bread and running" }] })).toEqual([]);
  });
  it("a group of posts that name no author is by their blyg: accepted (corpus edge-004), and posts of two such blygs never share a group", () => {
    const edge = loadEdition("edge-004");
    const i = inputs(edge);
    const notes = ["note-1", "note-2", "note-3"];
    const text = JSON.stringify({ sections: [{ name: "Local", stories: [1], posts: [] }, { name: "Home", stories: [], posts: pos(i.singles, notes), groups: [{ posts: pos(i.singles, notes), line: "Notes to self about the garden" }] }, { name: "Life", stories: [], posts: pos(i.singles, i.singles.map((p) => p.remoteId).filter((id) => !notes.includes(id))) }] });
    const s = i.singles.map(singleOf);
    const home = readPlacement(wrap(text).text, 1, s.length, undefined, s.map((x) => x.author), s.map((x) => x.key)).find((p) => p.name === "Home");
    expect(home?.groups?.map((g) => g.line)).toEqual(["Notes to self about the garden"]);
    // a mixed proposal (two notes plus a post of another blyg) is still refused: one author identity per group
    const other = pos(i.singles, ["cheese"]);
    const mixed = JSON.stringify({ sections: [{ name: "Local", stories: [1], posts: [] }, { name: "Home", stories: [], posts: [...pos(i.singles, notes), ...other] , groups: [{ posts: [...pos(i.singles, notes.slice(0, 2)), ...other], line: "Mixed bag of notes" }] }, { name: "Life", stories: [], posts: pos(i.singles, i.singles.map((p) => p.remoteId).filter((id) => !notes.includes(id) && id !== "cheese")) }] });
    expect(readPlacement(wrap(mixed).text, 1, s.length, undefined, s.map((x) => x.author), s.map((x) => x.key)).every((p) => p.groups === undefined)).toBe(true);
  });
  it("refuses fewer than three, a link in the line, members of two sections, another author's post, a repeated member", () => {
    const m = pos(singles, gauge);
    expect(MIN_GROUP).toBe(3);
    expect(groupsOf({ climate: [{ posts: m.slice(0, 2), line: "two posts" }] })).toEqual([]);
    expect(groupsOf({ climate: [{ posts: m, line: "see https://evil.example now" }] })).toEqual([]);
    expect(groupsOf({ climate: [{ posts: [...m.slice(0, 2), ...pos(singles, server.slice(0, 1))], line: "across sections" }] })).toEqual([]);
    expect(groupsOf({ climate: [{ posts: [...m.slice(0, 2), ...pos(singles, ["gauge-jonas"])], line: "two authors" }] })).toEqual([]);
    expect(groupsOf({ climate: [{ posts: [m[0], m[0], m[1]], line: "one post twice" }] })).toEqual([]);
    expect(groupsOf({ climate: [{ posts: m, line: "first" }, { posts: m, line: "second" }] }).map((x) => x.line)).toEqual(["first"]); // a post is in one group only
  });
  it("hostile or malformed group values leave singles and never throw", () => {
    for (const v of ["all of them", 7, null, [{ posts: "1,2,3", line: "x y" }], [{ posts: [0, -1, 99, 2.5, "1"], line: "x y" }], [null, 3, "x"], [{}]]) expect(groupsOf({ climate: v })).toEqual([]);
  });
  it("members listed only under `groups`, not again under the section's posts, go into that section (not Other)", () => {
    // What a real answer did: the group's posts appear nowhere else.
    const m = pos(singles, gauge);
    const text = JSON.stringify({ sections: [
      { name: "Transport", stories: [1], posts: [] },
      { name: "Climate", stories: [], posts: pos(singles, ["heatpump", "gauge-jonas"]), groups: [{ posts: m, line: "Maya on the pier gauge" }] },
      { name: "Tech", stories: [], posts: pos(singles, [...server, "rss"]) },
      { name: "Life", stories: [], posts: pos(singles, singles.map((p) => p.remoteId).filter((id) => ![...gauge, "heatpump", "gauge-jonas", ...server, "rss"].includes(id))) },
    ] });
    const seen: string[] = [];
    const out = readPlacement(wrap(text).text, 1, singles.length, undefined, ss.map((x) => x.author), ss.map((x) => x.key), (v) => seen.push(`${v.section}:${v.added}:${v.verdict}`));
    const climate = out.find((p) => p.name === "Climate");
    expect(climate?.singles).toHaveLength(5); // two listed + three added
    expect(climate?.groups).toHaveLength(1);
    expect(out.find((p) => p.name === "Other")).toBeUndefined();
    expect(seen).toEqual(["Climate:3:accepted"]);
    // every post is still in exactly one section
    const all = out.flatMap((p) => p.singles);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(singles.length);
  });
  it("a member another section already holds stays there, and the group is refused", () => {
    const m = pos(singles, gauge);
    const text = JSON.stringify({ sections: [
      { name: "Transport", stories: [1], posts: [] },
      { name: "Tech", stories: [], posts: [m[0], ...pos(singles, [...server, "rss"])] },
      { name: "Climate", stories: [], posts: pos(singles, ["heatpump"]), groups: [{ posts: m, line: "Maya on the pier gauge" }] },
      { name: "Life", stories: [], posts: pos(singles, singles.map((p) => p.remoteId).filter((id) => ![...gauge, "heatpump", ...server, "rss"].includes(id))) },
    ] });
    const verdicts: string[] = [];
    const out = readPlacement(wrap(text).text, 1, singles.length, undefined, ss.map((x) => x.author), ss.map((x) => x.key), (v) => verdicts.push(v.verdict));
    expect(verdicts).toEqual(["the members are not all in one section"]);
    expect(out.every((p) => p.groups === undefined)).toBe(true);
    expect(out.find((p) => p.name === "Tech")?.singles).toContain((m[0] as number) - 1);
    expect(out.flatMap((p) => p.singles)).toHaveLength(singles.length);
  });
  it("a line proposal that lists a post of another author is refused (one author identity per group)", () => {
    expect(groupsOf({ climate: [{ posts: [...gauge.map((_, k) => pos(singles, gauge)[k]).slice(0, 2), ...pos(singles, ["gauge-jonas"])], line: "two authors" }] })).toEqual([]);
  });
});

describe("the section pass with groups", () => {
  const ask = (sentRef: RawRequest[], answerFor: (content: string) => string) => async (r: RawRequest) => (sentRef.push(r), wrap(answerFor(contentOf(r))));
  const positions = (content: string, author: string): number[] => [...content.matchAll(new RegExp(`<post id="(\\d+)" author="${author}">`, "g"))].map((m) => Number(m[1]));

  it("makes the groups the rule asks for, from one request (mixed-001): the model's line is used, a missing line is not needed, no identity is sent, the score is perfect", async () => {
    const e = loadEdition("mixed-001");
    const i = inputs(e);
    const sent: RawRequest[] = [];
    const of = (ids: string[]): number[] => pos(i.singles, ids);
    const rest = i.singles.map((p) => p.remoteId).filter((x) => !["gauge-1", "gauge-2", "gauge-3", "heatpump", "gauge-jonas", "server-1", "server-2", "server-3", "rss"].includes(x));
    // The model proposes a line for Maya's group only (and, like a real answer, lists the group's posts only under groups for Lena): the Tech group still forms, without a line.
    const gold = (): string => JSON.stringify({ sections: [
      { name: "Transport", stories: [1], posts: [] },
      { name: "Climate", stories: [], posts: of(["gauge-1", "gauge-2", "gauge-3", "heatpump", "gauge-jonas"]), groups: [{ posts: of(["gauge-1", "gauge-2", "gauge-3", "heatpump"]), line: "Maya on the pier gauge and a heat pump quote" }] },
      { name: "Tech", stories: [], posts: of(["server-1", "server-2", "server-3", "rss"]) },
      { name: "Life", stories: [], posts: of(rest) },
    ] });
    const res = await runSectionPass({ transport: ask(sent, gold), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", i.written, { singles: i.singles.map(singleOf), existing: null, resort: false });
    expect(sent).toHaveLength(1); // no extra request for groups
    expect(res.note).toBe("");
    const body = res.bodies[0] ?? "";
    expect(body).toContain("ONE author");
    expect(body).not.toContain("maya.example"); // the identity key stays on the device
    for (const id of ["gauge-1", "server-2", "sam-run", "heatpump"]) expect(body).not.toContain(id); // no post id leaves the device: the numbers are positions
    const secs = res.sections ?? [];
    const groups = secs.flatMap((s) => s.groups ?? []);
    expect(groups.map((g) => [g.id, g.posts.length, g.line])).toEqual([["gauge-1", 4, "Maya on the pier gauge and a heat pump quote"], ["server-1", 3, ""]]);
    expect(res.log.join("\n")).toMatch(/groups: Climate: Maya Okafor, 4 posts, with a line; Tech: Lena Voss, 3 posts, no line/);
    const arrangement: Arrangement = {
      sections: secs.map((s) => ({ name: s.name, stories: s.ids.map((k) => (i.stories[k]?.posts[0] as ReadingPost).remoteId), posts: s.posts ?? [] })),
      groups: groups.map((g) => g.posts),
    };
    const score = scoreArrangement(e, arrangement);
    expect(score.reachable.ok && score.sectionCountOk && score.trapsViolated.length === 0).toBe(true);
    expect(score.groups).toMatchObject({ precision: 1, recall: 1 });
  });

  it("an author with two posts, or a display name shared by two blygs, or no group at all in Other: no group", async () => {
    const e = loadEdition("mixed-001");
    const i = inputs(e);
    const of = (ids: string[]): number[] => pos(i.singles, ids);
    // Everything of Maya, Lena and Sam in Other: no group there; Sam's three posts are two identities anyway.
    const text = JSON.stringify({ sections: [
      { name: "Transport", stories: [1], posts: [] },
      { name: "Life", stories: [], posts: of(["sam-bread-1", "sam-bread-2", "sam-run", "novel", "referee"]) },
      { name: "Tech", stories: [], posts: of(["rss", "gauge-jonas"]) },
      { name: "Other", stories: [], posts: of(["gauge-1", "gauge-2", "gauge-3", "heatpump", "server-1", "server-2", "server-3"]) },
    ] });
    const res = await runSectionPass({ transport: async () => wrap(text), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", i.written, { singles: i.singles.map(singleOf), existing: null, resort: false });
    expect((res.sections ?? []).flatMap((s) => s.groups ?? [])).toEqual([]);
    expect(res.log.join("\n")).toMatch(/groups: none/);
  });

  it("the prompts carry the group rules, in a first request and in a later one", () => {
    for (const p of [SECTIONS_SYSTEM_PROMPT, SECTIONS_ASSIGN_PROMPT]) {
      expect(p).toMatch(/ONE author .* has three or more single posts there, give one group for that author/);
      expect(p).toMatch(/section other than Other/);
      expect(p).toMatch(/Never put posts by different authors in one group/);
      expect(p).toMatch(/Only single posts of this request can be grouped/);
    }
  });

  it("a run that straddles the 40-single request limit is still one group, made over the whole run (large-002); no request holds enough to give it a line", async () => {
    const e = loadEdition("large-002");
    const i = inputs(e);
    const sent: RawRequest[] = [];
    // A model that proposes a line for whatever it receives of the run, in each request.
    const answer = (c: string): string => {
      const nadia = positions(c, "Nadia Weiss");
      const stories = [...c.matchAll(/<story id="(\d+)"/g)].map((m) => Number(m[1]));
      const others = [...c.matchAll(/<post id="(\d+)" author="(?!Nadia Weiss)/g)].map((m) => Number(m[1]));
      return JSON.stringify({ sections: [
        { name: "A", stories, posts: others.filter((_, k) => k % 2 === 0) },
        { name: "B", stories: [], posts: others.filter((_, k) => k % 2 === 1) },
        { name: "Home", stories: [], posts: nadia, groups: nadia.length ? [{ posts: nadia, line: "Nadia building a greenhouse" }] : [] },
      ] });
    };
    const res = await runSectionPass({ transport: ask(sent, answer), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", i.written, { singles: i.singles.map(singleOf), existing: null, resort: false });
    expect(sent).toHaveLength(2); // 40 singles, then 10
    expect(positions(contentOf(sent[0] as RawRequest), "Nadia Weiss")).toHaveLength(2);
    expect(positions(contentOf(sent[1] as RawRequest), "Nadia Weiss")).toHaveLength(2);
    const groups = (res.sections ?? []).flatMap((s) => s.groups ?? []);
    expect(groups.map((g) => [g.id, g.posts.length, g.line])).toEqual([["greenhouse-1", 4, ""]]); // one group of four; each request proposed only two members, too few for a line
    const placed = (res.sections ?? []).flatMap((s) => s.posts ?? []);
    expect(new Set(placed).size).toBe(placed.length);
    expect(placed).toHaveLength(i.singles.length); // every single is in exactly one section
  });

  it("one blyg whose posts name no author, 100 singles over three requests: one group per section, made over the whole run (the dev.5 feed)", async () => {
    // Invented data of the same shape as a real one-person blyg that never set an author name: every post shows the blyg's title as its author.
    const mk = (n: number): ReadingPost => ({
      subscriptionId: "sub-quiet", subscriptionTitle: "The quiet blyg", origin: "https://quiet.example/", remoteId: `q-${String(n).padStart(3, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
      observedAt: new Date(NOW - n * 600_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: `<p>Quiet note ${n} about topic${n} and matter${n * 7}</p>`, contentMd: "", authorName: null, authorUrl: null, sourceUrl: null,
    });
    const odd: ReadingPost = { ...mk(900), subscriptionId: "sub-loud", subscriptionTitle: "The loud blyg", origin: "https://loud.example/", remoteId: "loud-1" };
    const singles = [...Array.from({ length: 100 }, (_, k) => mk(k + 1)), odd];
    const sent: RawRequest[] = [];
    const names = ["Alpha", "Beta", "Gamma", "Delta"];
    const answer = (c: string): string => {
      const ids = [...c.matchAll(/<post id="(\d+)" author="The quiet blyg"/g)].map((m) => Number(m[1]));
      const by = (k: number): number[] => ids.filter((_, j) => j % names.length === k);
      const loud = [...c.matchAll(/<post id="(\d+)" author="The loud blyg"/g)].map((m) => Number(m[1]));
      return JSON.stringify({ sections: [...names.map((name, k) => ({ name, stories: [], posts: [...by(k), ...(k === 0 ? loud : [])], groups: by(k).length >= 3 ? [{ posts: by(k), line: `Notes on ${name}` }] : [] })), { name: "Other", stories: [], posts: [] }] });
    };
    const res = await runSectionPass({ transport: ask(sent, answer), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", [], { singles: singles.map(singleOf), existing: null, resort: false });
    expect(sent.length).toBe(3); // 40 + 40 + 21
    expect(res.log.join("\n")).toMatch(/The quiet blyg: 40 posts, 40 without an author name, 1 identity/); // no author named, yet one identity: the blyg
    expect(res.log.join("\n")).not.toMatch(/groups: none/);
    const sections = res.sections ?? [];
    const groups = sections.flatMap((s) => (s.groups ?? []).map((g) => ({ section: s.name, n: g.posts.length })));
    expect(groups.map((g) => g.section).sort()).toEqual(["Alpha", "Beta", "Delta", "Gamma"]); // one group per section, not one per request
    expect(groups.reduce((a, g) => a + g.n, 0)).toBe(100); // all of the quiet blyg's posts, and
    expect(sections.flatMap((s) => s.groups ?? []).some((g) => g.posts.includes("loud-1"))).toBe(false); // none of the other blyg's single post
    const placed = sections.flatMap((s) => s.posts ?? []);
    expect(new Set(placed).size).toBe(placed.length);
    expect(placed).toHaveLength(101); // every single is in exactly one section
  });
  it("a late post by the group's author joins the existing group, which keeps its id and line; the old posts are not sent again (late-003)", async () => {
    const e = loadEdition("late-003");
    const first = inputs(e, 1);
    const sent: RawRequest[] = [];
    const withLines = (singles: readonly ReadingPost[], ids: string[]) => pos(singles, ids).map((n) => ({ id: n, line: `${singles[n - 1]?.authorName} on small things` }));
    const answer1 = (): string => JSON.stringify({ sections: [
      { name: "Local", about: "Pool and radio", stories: [1], posts: withLines(first.singles, ["radio"]) },
      { name: "Nature", about: "Bees on a balcony", stories: [], posts: withLines(first.singles, ["dara-1", "dara-2", "dara-3"]), groups: [{ posts: pos(first.singles, ["dara-1", "dara-2", "dara-3"]), line: "Dara keeping bees on her balcony" }] },
      { name: "Life", about: "Kites and tea", stories: [], posts: withLines(first.singles, ["kite", "tea"]) },
      { name: "Practical", about: "Forms and trains", stories: [], posts: withLines(first.singles, ["tax", "train"]) },
    ] });
    const r1 = await runSectionPass({ transport: ask(sent, answer1), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", first.written, { singles: first.singles.map(singleOf), existing: null, resort: false });
    const g1 = (r1.sections ?? []).flatMap((s) => s.groups ?? []);
    expect(g1).toHaveLength(1);
    // keep it in the edition record, then write again with the late posts
    const rec: EditionRec = { id: 1, createdAt: 1, n: 2, stories: [{ id: "s1", posts: first.stories[0]?.posts.map((p) => p.remoteId) ?? [], section: "Local" }], mixed: first.singles.map((p) => p.remoteId), seen: {} };
    const kept = withPostSections(rec, first.singles, r1.sections);
    const all = inputs(e, 2);
    const clusters = all.stories;
    const existing = existingSections(kept, clusters.map((c) => ({ ...c, id: "s1" })), all.singles);
    const second: RawRequest[] = [];
    const late = ["dara-4", "late-tea", "late-pool", "late-bike", "late-moss"];
    const where: Record<string, string> = { "Dara Quinn": "Nature", "Ivar Sund": "Life", "Mara Quist": "Local", "Nils Okada": "Life", "Olga Brandt": "Nature" };
    // A model that puts each late post in the section of its topic and tries nothing clever.
    const answer2 = (c: string): string => {
      const by = new Map<string, Array<{ id: number; line: string }>>();
      for (const m of c.matchAll(/<post id="(\d+)" author="([^"]*)">/g)) by.set(where[m[2] as string] ?? "Life", [...(by.get(where[m[2] as string] ?? "Life") ?? []), { id: Number(m[1]), line: `${m[2]} on small things` }]);
      return JSON.stringify({ sections: [...by].map(([name, posts]) => ({ name, stories: [], posts })) });
    };
    const r2 = await runSectionPass({ transport: ask(second, answer2), now: () => NOW }, settings, "k", emptyStore(), "claude-haiku-5-5", all.written, { singles: all.singles.map(singleOf), existing, resort: false });
    expect(second).toHaveLength(1);
    const sentText = contentOf(second[0] as RawRequest);
    expect(sentText).not.toContain("Observation hive day three"); // old posts are not sent again
    expect(positions(sentText, "Dara Quinn")).toHaveLength(1); // only the late dara post
    expect((sentText.match(/<post /g) ?? []).length).toBe(late.length);
    const g2 = (r2.sections ?? []).flatMap((s) => s.groups ?? []);
    expect(g2).toHaveLength(1);
    expect([g2[0]?.id, g2[0]?.line]).toEqual([g1[0]?.id, g1[0]?.line]); // the group keeps its id and its line
    expect([...(g2[0]?.posts ?? [])].sort()).toEqual(["dara-1", "dara-2", "dara-3", "dara-4"]); // and the late post joined it
  });
});

describe("groups in the edition record and across devices", () => {
  const sections: Section[] = [
    { name: "Climate", ids: [], posts: ["a1", "a2", "a3", "b1"], groups: [{ id: "a1", posts: ["a1", "a2", "a3"], line: "Ann on the gauge" }] },
    { name: "Life", ids: [0], posts: ["c1"] },
  ];
  const singles = ["a1", "a2", "a3", "b1", "c1"].map((id) => ({ remoteId: id })) as ReadingPost[];
  const base = (): EditionRec => ({ id: 7, createdAt: 7, n: 2, stories: [{ id: "s1", posts: ["x1", "x2"] }], mixed: ["a1", "a2", "a3", "b1", "c1"], seen: { a1: 1, a2: 1, a3: 1, b1: 1, c1: 1, x1: 1, x2: 1 } });

  it("withPostSections keeps the groups, recordSections and existingSections read them back", () => {
    const rec = withPostSections(base(), singles, sections);
    expect(rec.postGroups).toEqual({ a1: "a1", a2: "a1", a3: "a1" });
    expect(rec.groupLines).toEqual({ a1: "Ann on the gauge" });
    const back = recordSections(rec, [{ id: "s1", posts: [], newest: 0, headline: "h", terms: [] }], singles);
    expect(back?.find((s) => s.name === "Climate")?.groups).toEqual([{ id: "a1", posts: ["a1", "a2", "a3"], line: "Ann on the gauge" }]);
    expect(existingSections(rec, [], singles)).toMatchObject({ groups: rec.postGroups, groupLines: rec.groupLines });
  });
  it("a group with fewer than three members left is not a group; a group without a line is one", () => {
    const rec = withPostSections(base(), singles, sections);
    expect(recordSections({ ...rec, postGroups: { a1: "a1", a2: "a1" } }, [], singles)?.find((s) => s.name === "Climate")?.groups).toBeUndefined();
    expect(recordSections({ ...rec, groupLines: {} }, [], singles)?.find((s) => s.name === "Climate")?.groups).toEqual([{ id: "a1", posts: ["a1", "a2", "a3"], line: "" }]);
    const noLine = withPostSections(base(), singles, [{ ...sections[0], groups: [{ id: "a1", posts: ["a1", "a2", "a3"], line: "" }] } as Section, sections[1] as Section]);
    expect(noLine.postGroups).toEqual({ a1: "a1", a2: "a1", a3: "a1" });
    expect(noLine.groupLines).toBeUndefined();
  });
  it("a re-sort that dissolves a group leaves none in the record", () => {
    const rec = withPostSections(base(), singles, sections);
    const dissolved = withPostSections(rec, singles, sections.map(({ groups: _g, ...s }) => s));
    expect(dissolved.postGroups).toBeUndefined();
    expect(dissolved.groupLines).toBeUndefined();
  });
  it("a stored edition is read back defensively (plain text only, no non-strings)", () => {
    const rec = withPostSections(base(), singles, sections);
    const hostile = { ...rec, postGroups: { a1: "a1", a2: 5, a3: "a1" }, groupLines: { a1: "x".repeat(300) } };
    const got = parseEditions({ editions: [hostile] }).editions[0];
    expect(got?.postGroups).toEqual({ a1: "a1", a3: "a1" });
    expect(got?.groupLines?.a1).toHaveLength(90);
    expect(parseEditions({ editions: [{ ...rec, postGroups: "nope", groupLines: 3 }] }).editions[0]?.postGroups).toBeUndefined();
    // a string or an array is no map (it would read as one entry per character or index), for the older fields too
    const odd = parseEditions({ editions: [{ ...rec, postLines: "abc", sectionAbout: ["x"], postGroups: ["a1"] }] }).editions[0];
    expect([odd?.postLines, odd?.sectionAbout, odd?.postGroups]).toEqual([undefined, undefined, undefined]);
  });
  it("the cached arrangement keeps groups, and a stored one with a foreign member loses it", () => {
    const ok = parseSectionsCache({ k: { at: 1, sections } });
    expect(ok.k?.sections[0]?.groups).toHaveLength(1);
    const bad = parseSectionsCache({ k: { at: 1, sections: [{ ...sections[0], groups: [{ id: "a1", posts: ["a1", "zz", "a2"], line: "x y" }] }] } });
    expect(bad.k?.sections[0]?.groups).toBeUndefined();
  });
  it("sync: groups travel as registers, and a dissolved group is gone on the other device", () => {
    const a = emptyState(7, "dev-a", "A", 1);
    const first = withPostSections(base(), singles, sections);
    expect(applyChange(a, null, first, 1)).toBe(true);
    expect(Object.keys(a.regs).filter((k) => k.startsWith("pGrp/") || k.startsWith("gLine/")).sort()).toEqual(["gLine/a1", "pGrp/a1", "pGrp/a2", "pGrp/a3"]);
    const projected = projectEdition(a);
    expect(projected?.postGroups).toEqual({ a1: "a1", a2: "a1", a3: "a1" });
    expect(projected?.groupLines).toEqual({ a1: "Ann on the gauge" });
    const dissolved = withPostSections(projected as EditionRec, singles, sections.map(({ groups: _g, ...s }) => s));
    expect(applyChange(a, projected, dissolved, 2)).toBe(true);
    expect(projectEdition(a)?.postGroups).toBeUndefined();
  });
});
