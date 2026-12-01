process.env.TZ = "Europe/Berlin";
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_KEY_BYTES, keyOf, KEY_EDITIONS } from "../../src/digest/sync/dataKey";
import { keyFactsOf } from "../../src/digest/keyFacts";
import { digestChecks } from "../../src/digest/checks";
import { recordFactsOf } from "../../src/digest/reportFacts";
import type { ListFacts, PageFacts } from "../../src/digest/report";
import type { EdState } from "../../src/digest/sync/state";
import { FILL_SYSTEM_PROMPT } from "../../src/digest/sectionFill";
import { SECTIONS_ASSIGN_PROMPT } from "../../src/digest/sections";
import type { RawRequest, RawResponse } from "../../src/platform/http";
import type { ReadingPost } from "../../src/studio/reading";
import { DataJson, T0, device, mkPost, provider as harnessProvider } from "./sync-harness";

// Run with KEY_SIZE_OUT=<file> to get the whole table as JSON. Measurement of what fills a device's key in data.json (the stability spike's W-key): a realistic edition (about 200 posts: 15 stories of 3 to 7 posts, the rest single posts with a
// line, six sections), written through the real write path, three days running, then the key taken apart by part. Invented names and text; the lengths are those of a real report.
const DAY = 24 * 3600_000;
const wrap = (obj: unknown): RawResponse => ({ status: 200, headers: {}, text: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }], usage: { input_tokens: 100, output_tokens: 50 } }) });
const SECTION_NAMES = ["AI and Computing", "Blygger Project", "Play and Politics", "Ideas and Theory", "Life and Leisure", "Other"];
const pad = (s: string, n: number): string => (s.length >= n ? s.slice(0, n) : `${s} ${"lorem ipsum dolor sit amet ".repeat(Math.ceil(n / 27))}`.slice(0, n));

/** The harness provider with texts as long as the real ones (a headline of about 60 characters, a summary of about 220, a line of about 90). */
function longProvider() {
  const inner = harnessProvider();
  return {
    ...inner,
    transport: async (r: RawRequest): Promise<RawResponse> => {
      const b = JSON.parse(r.body ?? "") as { system?: string; messages: Array<{ content: string }> };
      const content = b.messages[0]?.content ?? "";
      const posts = [...content.matchAll(/<post id="(\d+)"(?: author="([^"]*)")?/g)].map((m) => ({ id: Number(m[1]), author: m[2] ?? "Ann" }));
      inner.requests.push(r);
      if (b.system === FILL_SYSTEM_PROMPT) return wrap({ about: [...content.matchAll(/<section[^>]*>([^<]+)<\/section>/g)].map((m) => ({ name: m[1] ?? "", about: pad(`About ${m[1] ?? ""}`, 80) })), lines: posts.map(({ id, author }) => ({ id, line: pad(`${author} on thing ${id}`, 90) })) });
      if (b.system === SECTIONS_ASSIGN_PROMPT || content.includes("<story id=")) {
        const ids = [...content.matchAll(/<story id="(\d+)">/g)].map((m) => Number(m[1]));
        return wrap({ sections: SECTION_NAMES.map((name, k) => ({ name, about: pad(`About ${name}`, 80), stories: ids.filter((i) => i % SECTION_NAMES.length === k), posts: k === 0 ? posts.map(({ id, author }) => ({ id, line: pad(`${author} on thing ${id}`, 90) })) : [] })) });
      }
      const ids = [...content.matchAll(/<cluster id="(\d+)">/g)].map((m) => Number(m[1]));
      return wrap({ clusters: ids.map((id) => ({ id, headline: pad(`Headline ${id} about a subject`, 60), summary: pad(`Summary ${id}`, 220) })) });
    },
  };
}

let n = 0;
const word = (k: number): string => k.toString(36).padStart(6, "q");
/** One day's list: 15 stories (a lead and 2 to 6 replies) and single posts of their own, up to `total` posts, all inside the 29 h window before `now`. */
function dayPosts(now: number, total: number): ReadingPost[] {
  const out: ReadingPost[] = [];
  for (let s = 0; s < 15; s++) {
    const lead = mkPost(`${word(++n)} ${word(++n)} ${word(++n)} lead of story ${s} on topic ${word(n)}`, { at: now - 20 * 3600_000 + s * 1000, authorName: `Writer ${s % 5}` });
    out.push(lead);
    for (let r = 0; r < 2 + (s % 5); r++) out.push(mkPost(`${word(++n)} reply ${r} to ${word(s)}`, { isReply: true, stubTarget: { origin: lead.origin ?? "", id: lead.remoteId }, authorName: `Writer ${(s + r) % 5}`, at: now - 10 * 3600_000 + s * 1000 + r }));
  }
  while (out.length < total) out.push(mkPost(`${word(++n)} ${word(++n)} ${word(++n)} a single remark`, { at: now - 9 * 3600_000 + out.length * 1000, authorName: `Writer ${out.length % 7}` }));
  return out;
}

const bytes = (v: unknown): number => JSON.stringify(v).length;
export interface Part { part: string; bytes: number; count: number }
/** One edition of a key, taken apart: the post-time map, the registers by name group (value and the stamp around it apart), and the rest. */
export function partsOf(e: EdState): Part[] {
  const parts = new Map<string, Part>();
  const add = (part: string, b: number): void => void parts.set(part, { part, bytes: (parts.get(part)?.bytes ?? 0) + b, count: (parts.get(part)?.count ?? 0) + 1 });
  for (const [k, t] of Object.entries(e.posts)) add("posts (id → time)", bytes(k) + bytes(t) + 2);
  for (const [k, r] of Object.entries(e.regs)) {
    const group = k.includes("/") ? `${k.slice(0, k.indexOf("/"))}/…` : k;
    const value = bytes(r.v);
    add(`regs ${group} · value`, value + 0);
    add(`regs ${group} · key + stamp`, bytes(k) + bytes(r) - value + 2);
  }
  const total = bytes(e);
  const sum = [...parts.values()].filter((p) => p.part.startsWith("posts") || p.part.startsWith("regs")).reduce((s, p) => s + p.bytes, 0);
  parts.set("(envelope)", { part: "(envelope)", bytes: total - sum, count: 1 });
  return [...parts.values()];
}

const ME = "a1b2c3d4e5f6"; // a real device id: 12 hex characters (src/digest/sync/device.ts)

/** `days` editions in a row on one device, each written through the real write path from a list of `posts` posts; the key as the device wrote it to data.json. */
async function run(days: number, posts: number) {
  const prov = longProvider();
  const da = new DataJson();
  const d = device(ME, "A", prov, T0, { data: da });
  for (let day = 0; day < days; day++) {
    const now = T0 + day * DAY;
    d.setNow(now);
    const list = dayPosts(now, posts);
    for (let round = 0, before = -1; round < 6 && prov.requests.length !== before; round++) {
      before = prov.requests.length;
      const info = await d.editions.open(list);
      await d.write(info.grouped.clusters, info.grouped.mixed);
    }
  }
  const key = da.json[keyOf(ME)] as { editions: EdState[] } | undefined;
  return { key, total: key ? bytes(key) : 0, requests: prov.requests.length, d, current: await d.editions.current() };
}
const has = (e: EdState, prefix: string): boolean => Object.keys(e.regs).some((k) => k === prefix || k.startsWith(`${prefix}/`));
const group = (parts: Part[], re: RegExp): number => parts.filter((p) => re.test(p.part)).reduce((n, p) => n + p.bytes, 0);

describe("what fills a device's key in data.json", () => {
  it("one written edition by part, and what an edition costs per post (200 posts, a real device id)", async () => {
    const one = await run(1, 200);
    const e = one.key?.editions[0];
    expect(e).toBeDefined();
    const parts = partsOf(e as EdState).sort((a, b) => b.bytes - a.bytes);
    const sweep: Array<{ posts: number; bytes: number; kept: boolean; recorded: number; lines: number; hist: boolean }> = [];
    for (const posts of [100, 150, 200, 250]) {
      const r = await run(1, posts);
      const x = r.key?.editions[0];
      sweep.push({ posts, bytes: r.total, kept: r.key !== undefined, recorded: x ? Object.keys(x.posts).length : 0, lines: x ? Object.keys(x.regs).filter((k) => k.startsWith("pLine/")).length : 0, hist: x ? has(x, "hist") : false });
    }
    const three = await run(3, 200);
    const out = { cap: MAX_KEY_BYTES, kept: KEY_EDITIONS, one: { total: bytes(e), parts }, sweep, three: { total: three.total, editions: (three.key?.editions ?? []).map((x) => ({ id: x.id, bytes: bytes(x), hist: has(x, "hist"), ai: has(x, "ai"), sx: has(x, "sx"), txt: has(x, "txt") })) } };
    if (process.env.KEY_SIZE_OUT) writeFileSync(process.env.KEY_SIZE_OUT, JSON.stringify(out, null, 1));
    // Guards (generous: the point is to notice a jump, not to pin a byte count).
    expect(bytes(e)).toBeLessThan(MAX_KEY_BYTES * 0.8); // one edition of 200 posts leaves room under the cap
    expect(group(parts, /^regs .* · key \+ stamp$/)).toBeGreaterThan(0);
    expect(three.total).toBeLessThanOrEqual(MAX_KEY_BYTES);
    const newest = three.key?.editions[0];
    expect(newest && has(newest, "hist") && has(newest, "ai") && has(newest, "sx")).toBe(true); // the newest edition is never thinned
    // A finding, not a promise: at this size a real device's key holds fewer editions than KEY_EDITIONS (here one: the older ones no longer fit beside the newest). When the store work changes that, this line changes.
    expect(three.key?.editions.length ?? 0).toBeLessThan(KEY_EDITIONS);
  });

  // 2/3 follow-ups, item 2: an edition too large for the cap used to say "n/a" (the blind spot of #186): the second transport silently stopped carrying the newest edition.
  it("an edition too large for the cap gives W-key fail (also when an older, smaller key is still on disk), not ok or n/a; a fitting one is ok and the facts say which editions the key carries", async () => {
    const big = await run(1, 100);
    // A very busy day: thousands of posts join the edition's record (about 70 bytes each: id and first-seen time), past what the cap holds.
    const many = Array.from({ length: 4000 }, (_, i) => mkPost(`${word(++n)} ${word(++n)} remark number ${i}`, { at: T0 - 3600_000 - i * 1000, authorName: `Writer ${i % 9}` }));
    await big.d.editions.open([...dayPosts(T0, 100), ...many]);
    big.current = await big.d.editions.current();
    // The key written while the edition was small stays on disk (stale): its size alone looks fine. The device knows its current state no longer fits.
    expect(big.d.sync.ownKeyBytes()).toBeGreaterThan(0);
    const rec = recordFactsOf(big.current);
    expect(rec).not.toBeNull();
    const facts = keyFactsOf(big.d.sync, MAX_KEY_BYTES, big.current?.id ?? null);
    expect(facts).toMatchObject({ transport: true, due: true, behind: true });
    const noList: ListFacts | null = null;
    const page = { since: 0, until: 1, stories: [], drawnLines: [], sections: null, sync: { changeSeen: null, paintedFrom: null } } as unknown as PageFacts;
    const checks = digestChecks(page, rec, noList, { key: facts, runs: [] } as never);
    const wkey = checks.find((c) => c.id === "W-key");
    expect(wkey?.verdict).toBe("fail");
    expect(wkey?.detail).toContain("behind=yes");

    const small = await run(1, 100);
    const ok = keyFactsOf(small.d.sync, MAX_KEY_BYTES, small.current?.id ?? null);
    expect(ok.bytes).toBeGreaterThan(0);
    expect(ok.carries?.map((c) => c.id)).toEqual([small.current?.id]);
    expect(ok.carries?.[0]?.registers).toBeGreaterThan(50);
    expect(digestChecks(page, recordFactsOf(small.current), noList, { key: ok, runs: [] } as never).find((c) => c.id === "W-key")?.verdict).toBe("ok");
  });
});
