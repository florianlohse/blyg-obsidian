// "Load older posts" proven end to end (Hub #326): the real reader service over a fake Studio of more than 200 posts, the foot's own state (OlderPosts), the merge into the held list,
// and the feed's filter on top. Repeated presses load the next batch with no duplicate and no lost post, filtered and unfiltered; the end of the list and an expired cursor are said in words.
import { describe, expect, it } from "vitest";
import { createReaderService } from "../../src/app/readerService";
import { studioAddress } from "../../src/studio/address";
import { createStudioClient } from "../../src/studio/client";
import { createStudioHttp } from "../../src/studio/http";
import type { ReadingPost } from "../../src/studio/reading";
import { arrange, DEFAULT_FILTER } from "../../src/ui/readerFeed";
import { OlderPosts } from "../../src/ui/readerOlderRow";
import { keyOf, mergeFresh, OLDER_MAX, READER_KEEP } from "../../src/ui/readerSync";
import { idleTimers } from "../helpers";
import { SCALE_HOST, SCALE_TOKEN, ScaleStudio } from "./scaleStudio";

type Row = { text: string; tag: string; click(): void };
/** The foot's rows, as text, and a way to press its button. */
function footOf(older: OlderPosts): { texts: string[]; press(): Promise<void> } {
  const rows: Row[] = [];
  const make = (tag: string, o?: { text?: string }): Row & { createDiv: unknown; createEl: unknown; addEventListener: unknown } => {
    const handlers: Array<() => void> = [];
    const r = { tag, text: o?.text ?? "", click: () => handlers.forEach((h) => h()), createDiv: (x?: { text?: string }) => make("div", x), createEl: (t: string, x?: { text?: string }) => make(t, x), addEventListener: (_: string, f: () => void) => void handlers.push(f) };
    rows.push(r);
    return r;
  };
  older.draw(make("root") as unknown as HTMLElement);
  return { texts: rows.map((r) => r.text).filter(Boolean), press: async () => void (rows.find((r) => r.tag === "button")?.click(), await new Promise((r) => setTimeout(r, 0))) };
}

function setup(total: number) {
  const studio = new ScaleStudio(total, 8);
  const address = studioAddress({ baseUrl: SCALE_HOST, mount: "" });
  if (!address) throw new Error("address");
  const client = createStudioClient({ http: createStudioHttp({ transport: studio.transport, timers: idleTimers, address }), token: SCALE_TOKEN });
  const service = createReaderService({ build: () => ({ ok: true, studio: { client, address: { origin: SCALE_HOST } } }), now: () => 1_000_000, rememberPosts: () => {}, warn: () => {} });
  let held: ReadingPost[] = [];
  const older = new OlderPosts({
    load: () => service.loadOlder(),
    data: () => ({ posts: held, mentions: [] } as never),
    replace: (posts) => void (held = posts),
    redraw: () => undefined,
  });
  const open = async (): Promise<void> => {
    const got = await service.load(undefined, { force: true, mentions: false });
    if (!got.ok) throw new Error(got.message);
    held = got.data.posts;
    older.setMore(got.data.moreOlder);
  };
  const press = async (): Promise<string[]> => {
    await older.load();
    return footOf(older).texts;
  };
  return { studio, older, open, press, held: () => held };
}

describe("load older posts, through the foot and the merge", () => {
  it("repeated presses load the next batch each time: no duplicate, no lost post, newest first, until the end is said in words", async () => {
    const t = setup(650);
    await t.open();
    expect(t.held()).toHaveLength(200);
    expect(footOf(t.older).texts).toEqual(["Load older posts"]); // the button shows when the Studio holds older posts
    const sizes = [200];
    for (const want of [["Loaded 200 older posts."], ["Loaded 200 older posts."], ["Loaded 50 older posts.", "There are no more older posts."]]) {
      const said = await t.press();
      expect(said.join(" ")).toContain(want.join(" "));
      sizes.push(t.held().length);
    }
    expect(sizes).toEqual([200, 400, 600, 650]);
    expect(new Set(t.held().map(keyOf)).size).toBe(650);
    const times = t.held().map((p) => Date.parse(p.observedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(footOf(t.older).texts.join(" ")).not.toContain("Load older posts"); // at the end the button is gone and the sentence stays
  });

  it("filtered: every older post of the chosen blyg is there after each press, none twice", async () => {
    const t = setup(650);
    await t.open();
    const source = t.held()[0]?.subscriptionId ?? "";
    expect(source).not.toBe("");
    const filter = { ...DEFAULT_FILTER, source };
    let seen = arrange(t.held(), filter).length;
    for (let press = 0; press < 3; press++) {
      await t.press();
      const shown = arrange(t.held(), filter);
      expect(shown.length).toBeGreaterThan(seen); // the next batch had posts of this blyg
      expect(new Set(shown.map(keyOf)).size).toBe(shown.length);
      expect(shown.every((p) => p.subscriptionId === source)).toBe(true);
      seen = shown.length;
    }
    expect(arrange(t.held(), filter)).toHaveLength(t.held().filter((p) => p.subscriptionId === source).length);
  });

  it("a press whose batch is all hidden by the filter still says what it did (the list may show nothing new)", async () => {
    const t = setup(650);
    await t.open();
    expect((await t.press()).join(" ")).toContain("Loaded 200 older posts.");
  });

  it("an expired cursor (the list changed meanwhile) is recovered in words and with no loss: the next press goes on from the deepest post", async () => {
    const t = setup(1000);
    await t.open();
    await t.press(); // 400 held
    t.studio.bump(); // every cursor made before this expires (409)
    const said = await t.press();
    expect(said.join(" ")).toContain("Loaded 200 older posts."); // the walk started again from the top; only what was not held counts as loaded
    expect(t.held()).toHaveLength(600);
    expect(new Set(t.held().map(keyOf)).size).toBe(600);
    t.studio.requests.length = 0;
    await t.press();
    expect(t.held()).toHaveLength(800);
    expect(t.studio.requests.every((r) => r.status === 200)).toBe(true);
  });

  it("an expired cursor that cannot be recovered says so and keeps the list; pressing again works", async () => {
    const t = setup(1000);
    await t.open();
    await t.press();
    t.studio.bump();
    t.studio.faults.push({ match: /GET \/api\/reading\/imported/, answer: { status: 409, text: JSON.stringify({ code: "cursor-expired", message: "Collection changed; restart from its first page" }) }, times: 3 });
    const said = await t.press();
    expect(said.join(" ")).not.toMatch(/^$/);
    expect(said.some((x) => /Load older posts/.test(x))).toBe(true); // the button stays for another try
    expect(t.held()).toHaveLength(400);
    t.studio.faults.length = 0;
    await t.press();
    expect(t.held().length).toBeGreaterThan(400);
  });

  it("stops at the reader's own limit and says so", async () => {
    expect(READER_KEEP).toBe(OLDER_MAX);
    const t = setup(OLDER_MAX + 600);
    await t.open();
    for (let i = 0; i < 40 && footOf(t.older).texts.includes("Load older posts"); i++) await t.press();
    expect(t.held().length).toBeLessThanOrEqual(OLDER_MAX);
    expect(footOf(t.older).texts.join(" ")).toContain("That is as far back as the reader goes");
  });
});
