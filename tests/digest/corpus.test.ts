// Guards the digest corpus (tests/fixtures/digest): every edition file is well formed, its labels match what the deterministic code does today, and the AI-off page still reaches every
// post exactly once. A new edition file is picked up here by itself. When this fails after a change to the clustering, either the change is wrong or the label must be re-decided on purpose.
process.env.TZ = "Europe/Berlin";
import { describe, expect, it, vi } from "vitest";
import { clusterPosts } from "../../src/digest/cluster";
import { MAX_SECTIONS, MIN_SECTIONS, SECTIONS_MAX_SINGLES } from "../../src/digest/sections";
import { contentLine } from "../../src/digest/singleLine";
import { editionNames, groupsByRule, loadEdition, postsOf, type CorpusEdition } from "./corpus";

vi.mock("obsidian", () => ({ ItemView: class {} }));

const KINDS = ["same-author-different-thread", "different-author-same-topic", "display-name-collision", "no-author"];
const sorted = (xs: readonly string[]): string[] => [...xs].sort();

it("the corpus has at least one edition", () => expect(editionNames().length).toBeGreaterThan(0));

describe.each(editionNames())("corpus edition %s", (name) => {
  const e: CorpusEdition = loadEdition(name);
  const ids = e.posts.map((p) => p.id);
  const by = new Map(e.posts.map((p) => [p.id, p]));

  it("is well formed and uses only invented, example-domain data", () => {
    expect(e.id).toBe(name);
    expect(Number.isFinite(Date.parse(e.now))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of e.posts) {
      expect(p.text.trim(), p.id).not.toBe("");
      expect(Number.isFinite(p.hoursAgo) && p.hoursAgo >= 0, p.id).toBe(true);
      expect(p.blyg, p.id).toMatch(/^[a-z0-9-]+$/);
      if (p.replyTo) expect(by.has(p.replyTo), `${p.id} answers a post that exists`).toBe(true);
      for (const u of [p.authorUrl, ...(p.images ?? []).map((i) => i.src)].filter(Boolean) as string[]) expect(new URL(u).hostname, `${p.id}: ${u}`).toMatch(/\.example$/);
    }
  });

  it("labels refer to real posts, and a group is one author on one blyg", () => {
    const known = (xs: readonly string[]): void => xs.forEach((x) => expect(by.has(x), x).toBe(true));
    e.gold.stories.forEach(known);
    for (const g of e.gold.groups) {
      known(g.posts);
      expect(g.posts.length).toBeGreaterThanOrEqual(3);
      expect(new Set(g.posts.map((i) => `${by.get(i)?.blyg}|${by.get(i)?.author}`)).size, g.author ?? "the blyg").toBe(1);
      expect(by.get(g.posts[0] as string)?.author, "a group has the author of its posts (null: the blyg stands in)").toBe(g.author);
      expect(g.summary.length).toBeLessThanOrEqual(90);
    }
    for (const t of e.gold.notGrouped) {
      known(t.posts);
      expect(KINDS, t.kind).toContain(t.kind);
      expect(t.why.length).toBeGreaterThan(10);
      const who = t.posts.map((i) => by.get(i)!);
      if (t.kind === "display-name-collision") {
        expect(new Set(who.map((p) => p.author)).size, "one display name").toBe(1);
        expect(new Set(who.map((p) => p.blyg)).size, "two or more blygs").toBeGreaterThan(1);
      }
      if (t.kind === "no-author") {
        expect(who.every((p) => p.author === null), "no member names an author").toBe(true);
        expect(new Set(who.map((p) => p.blyg)).size).toBe(1);
      }
      if (t.kind === "different-author-same-topic") expect(new Set(who.map((p) => p.author)).size).toBeGreaterThan(1);
      if (t.kind === "same-author-different-thread") {
        expect(new Set(who.map((p) => p.blyg)).size).toBe(1);
        expect(new Set(who.map((p) => p.topic)).size).toBeGreaterThan(1);
      }
    }
  });

  it("the labelled groups are exactly what the rule makes of the reference sections", () => {
    const labelled = e.gold.groups.map((g) => [...g.posts].sort()).sort((a, b) => (a[0] as string).localeCompare(b[0] as string));
    expect(labelled).toEqual(groupsByRule(e));
  });

  it("the deterministic clustering still makes exactly the labelled stories; group members stay singles", () => {
    const stories = clusterPosts(postsOf(e)).filter((c) => c.posts.length > 1).map((c) => sorted(c.posts.map((p) => p.remoteId)));
    expect(stories.sort()).toEqual(e.gold.stories.map(sorted).sort());
    const inStory = new Set(stories.flat());
    for (const g of e.gold.groups) for (const id of g.posts) expect(inStory.has(id), `${id} must be a single`).toBe(false);
  });

  it("the reference sections hold every story and every single exactly once", () => {
    const first = new Set(e.gold.stories.map((s) => s[0]));
    const storyPosts = new Set(e.gold.stories.flat());
    const singles = ids.filter((i) => !storyPosts.has(i));
    expect(sorted(e.gold.sections.flatMap((s) => s.stories))).toEqual(sorted([...first] as string[]));
    expect(sorted(e.gold.sections.flatMap((s) => s.posts))).toEqual(sorted(singles));
    expect(e.gold.sections.length, "the pass makes 3 to 7 sections").toBeGreaterThanOrEqual(MIN_SECTIONS);
    expect(e.gold.sections.length).toBeLessThanOrEqual(MAX_SECTIONS);
  });

  it("late posts, hostile posts and the batch boundary are labelled consistently", () => {
    for (const p of e.posts) expect([undefined, 1, 2], p.id).toContain(p.wave);
    const late = e.posts.filter((p) => p.wave === 2).map((p) => p.id);
    expect(sorted((e.gold.lateArrivals ?? []).map((l) => l.post)), "every late post is labelled").toEqual(sorted(late));
    for (const l of e.gold.lateArrivals ?? []) expect(e.gold.sections.map((s) => s.name), l.post).toContain(l.section);
    if (late.length > 0) {
      // A late post never joins a story: the stories (and so the front page) are what the first write saw.
      const first = clusterPosts(postsOf(e, { upTo: 1 })).filter((c) => c.posts.length > 1).map((c) => sorted(c.posts.map((p) => p.remoteId)));
      expect(first.sort()).toEqual(e.gold.stories.map(sorted).sort());
      expect(e.gold.stories.flat().some((i) => late.includes(i))).toBe(false);
    }
    for (const h of e.gold.hostile ?? []) expect(by.has(h), h).toBe(true);
    if (e.batchBoundary) {
      expect(e.batchBoundary.singlesPerRequest, "the real limit").toBe(SECTIONS_MAX_SINGLES);
      const storyIds = new Set(e.gold.stories.flat());
      const newest = e.posts.filter((p) => !storyIds.has(p.id)).sort((a, b) => a.hoursAgo - b.hoursAgo).map((p) => p.id);
      const at = e.batchBoundary.straddling.map((i) => newest.indexOf(i));
      expect(Math.min(...at), "some member in the first request").toBeLessThan(SECTIONS_MAX_SINGLES);
      expect(Math.max(...at), "some member in the next").toBeGreaterThanOrEqual(SECTIONS_MAX_SINGLES);
    }
  });

  it("with AI off every post is reachable exactly once (a story, or one line in the Mixed bag)", () => {
    const clusters = clusterPosts(postsOf(e));
    const reached = clusters.flatMap((c) => c.posts.map((p) => p.remoteId));
    expect(sorted(reached)).toEqual(sorted(ids));
    for (const c of clusters.filter((c) => c.posts.length === 1)) expect(contentLine(c.posts[0]!), c.posts[0]!.remoteId).not.toBe("");
  });

  it("the image-free variant has the same posts and no image; the normal one keeps every declared image", () => {
    const withImg = postsOf(e);
    const without = postsOf(e, { images: false });
    expect(without.map((p) => p.remoteId)).toEqual(withImg.map((p) => p.remoteId));
    expect(without.some((p) => p.contentHtml.includes("<img"))).toBe(false);
    expect(withImg.filter((p) => p.contentHtml.includes("<img")).length).toBe(e.posts.filter((p) => (p.images ?? []).length > 0).length);
  });
});
