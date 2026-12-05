// Hub #352 items 1 and 2: an image-only post is called what it is wherever its words would show, never makes a story on its own, and is never sent to the model. Alt text is not text.
// Invented names and example.com addresses only.
import { describe, expect, it } from "vitest";
import { clusterPosts } from "../../src/digest/cluster";
import { planClusters, writeDigest, emptyStore, type LlmDeps, type LlmStore } from "../../src/digest/llm";
import { contentLine } from "../../src/digest/singleLine";
import { isImageOnly, ownWords } from "../../src/digest/quotes";
import { modelSingles, singleOf } from "../../src/digest/sections";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";

let n = 0;
const base = (html: string, over: Partial<ReadingPost> = {}): ReadingPost => ({
  subscriptionId: "s1", subscriptionTitle: "Example blyg", origin: "https://one.example.com/", remoteId: `im${String(++n).padStart(24, "0")}`, kind: "fragment", withdrawn: false, version: 1, readVersion: null,
  observedAt: new Date(Date.parse("2030-03-12T10:00:00Z") + n * 60_000).toISOString(), created: null, isReply: false, stubTarget: null, contentHtml: html, contentMd: "", authorName: "Ann", authorUrl: null, sourceUrl: null, ...over,
});
const IMG = '<p><img src="https://img.example.com/a.png" alt="A long descriptive alt text about a harbour at dusk"></p>';
const image = (over: Partial<ReadingPost> = {}): ReadingPost => base(IMG, over);
const words = (t: string, over: Partial<ReadingPost> = {}): ReadingPost => base(`<p>${t}</p>`, over);
const answers = (lead: ReadingPost, over: Partial<ReadingPost> = {}): Partial<ReadingPost> => ({ isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId }, ...over });

describe("an image-only post", () => {
  it("alt text is not its words: it reads 'Image post'", () => {
    const p = image();
    expect(ownWords(p)).toBe("");
    expect(isImageOnly(p)).toBe(true);
    expect(contentLine(p)).toBe("Image post");
    expect(contentLine(p, "Ann on a harbour at dusk")).toBe("A harbour at dusk"); // a saved line, when there is one, is still shown
  });
  it("never makes a story on its own: images that answer each other, or share an author, stay single rows", () => {
    const a = image();
    const b = image(answers(a));
    const c = image();
    const out = clusterPosts([a, b, c]);
    expect(out.map((x) => x.posts.length)).toEqual([1, 1, 1]);
    expect(out.every((x) => x.headline === "Image post")).toBe(true);
  });
  it("still joins a story of words that it answers", () => {
    const lead = words("Harbour lantern tide festival planned on the quay tonight, bring a coat.");
    const reply = image(answers(lead));
    const out = clusterPosts([lead, reply]);
    expect(out).toHaveLength(1);
    expect(out[0]?.posts.map((p) => p.remoteId)).toEqual([lead.remoteId, reply.remoteId]);
  });
});

describe("what goes to the model", () => {
  it("a story's request holds the words of its text posts only; a story of images alone is not planned", () => {
    const lead = words("Harbour lantern tide festival planned on the quay tonight, bring a coat.");
    const reply = image(answers(lead));
    const text = words("Lantern reply from the quay about the tide.", answers(lead));
    const [item] = planClusters([{ posts: [lead, reply, text], newest: 1, headline: "x", terms: [] }], "test-model");
    expect(item?.inner.match(/<post\b/g)).toHaveLength(2);
    expect(item?.postIds).toEqual([lead.remoteId, text.remoteId]);
    expect(planClusters([{ posts: [image(), image()], newest: 1, headline: "2 image posts", terms: [] }], "test-model")).toEqual([]);
  });
  it("single posts for the sections pass leave the image-only ones out", () => {
    const t = words("A short note about the tide table.");
    const i = image();
    expect(modelSingles([t, i]).map((p) => p.remoteId)).toEqual([t.remoteId]);
    expect(singleOf(t).excerpt).not.toBe("");
  });
  it("a write sends no image-only post: not in a story, not as a single", async () => {
    const sent: RawRequest[] = [];
    let st: LlmStore = emptyStore();
    const wrap = (text: string): RawResponse => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 5 } }) });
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
      now: () => 1,
    };
    const lead = words("Harbour lantern tide festival planned on the quay tonight, bring a coat.");
    const reply = words("Lantern reply from the quay about the tide.", answers(lead));
    const pic = image(answers(lead));
    const loose = image();
    const clusters = [{ posts: [lead, reply, pic], newest: 1, headline: "Harbour", terms: [] }];
    await writeDigest(deps, clusters, { singles: [loose] });
    const all = sent.map((r) => r.body ?? "").join("\n");
    expect(all).toContain("Harbour lantern");
    expect(all).not.toContain("harbour at dusk"); // the alt text
    expect(all).not.toContain("img.example.com");
    expect(all.match(/<post author=/g)).toHaveLength(2); // the lead and its text reply; the picture is not an empty <post>
    expect(all).not.toContain(pic.remoteId);
    expect(all).not.toContain(loose.remoteId);
  });
});
