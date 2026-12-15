// #405 (Florian, 2026-12-15): an ordinary [[Note name]] to a note of another route never blocks a publish. A page of a plain route that has a web address becomes a link to its
// public address; a note that is not published here stays as plain words (no brackets, nothing private published or linked); a published item of this Studio stays an id.
import { describe, expect, it } from "vitest";
import { translateStudioNames } from "../../src/studio/text";
import { STUDIO_ORIGIN } from "./fake-studio";
import { STUDIO_ROUTES, makeStudioWorld, tapStudio } from "./world";

const WEB = "https://example.com/essays/{slug}";
const routes = STUDIO_ROUTES.map((r) => (r.mode === "plain" ? { ...r, webUrl: WEB } : r));
const vault = {
  "studio/Thread.md": "---\nblyg_kind: thread\n---\nMy answer.\n",
  "website/essays/Wrestling With Eels.md": "---\ntitle: T\n---\nx\n",
  "studio/Unpublished.md": "A private thought.\n",
  "studio/Fragment one.md": "A first thought.\n",
};
const ctxOf = (w: ReturnType<typeof makeStudioWorld>, patch: object = {}) => ({ vault: w.deps.vault, routes, fromPath: "studio/Thread.md", origin: STUDIO_ORIGIN, fragmentCharCap: 800, ...patch });

describe("#405 inline links to notes of other routes", () => {
  it("a page of a plain route with a web address becomes its public link; alias and words are kept", () => {
    const w = makeStudioWorld({ vault });
    const out = translateStudioNames("Read [[Wrestling With Eels]] and [[Wrestling With Eels|this essay]].", ctxOf(w));
    expect(out.problems).toEqual([]);
    expect(out.text).toBe("Read [Wrestling With Eels](https://example.com/essays/wrestling-with-eels) and [this essay](https://example.com/essays/wrestling-with-eels).");
    expect(out.notes).toHaveLength(1);
    expect(out.notes[0]).toContain("https://example.com/essays/wrestling-with-eels");
  });

  it("a plain route without a web address leaves the words and never blocks", () => {
    const w = makeStudioWorld({ vault });
    const bare = STUDIO_ROUTES.map((r) => ({ ...r }));
    const out = translateStudioNames("Read [[Wrestling With Eels]].", ctxOf(w, { routes: bare }));
    expect(out.problems).toEqual([]);
    expect(out.text).toBe("Read Wrestling With Eels.");
  });

  it("an unpublished note of this Studio stays as plain words (it used to refuse the publish)", () => {
    const w = makeStudioWorld({ vault });
    const out = translateStudioNames("See [[Unpublished|that]] and [[Unpublished]].", ctxOf(w));
    expect(out.problems).toEqual([]);
    expect(out.text).toBe("See that and Unpublished.");
    expect(out.notes[0]).toContain("left as plain words");
  });

  it("a published item of this Studio still becomes its id, and an embed of an unpublished note is still refused", async () => {
    const w = makeStudioWorld({ vault });
    expect((await tapStudio(w, "studio/Fragment one.md")).status).toBe("published");
    const ok = translateStudioNames("See [[Fragment one]].", ctxOf(w));
    expect(ok.text).toMatch(/^See \[\[[0-9a-hjkmnp-tv-z]{26}\]\]\.$/);
    const quote = translateStudioNames("![[Unpublished]]", ctxOf(w));
    expect(quote.problems).toHaveLength(1);
  });

  it("a whole publish goes through with such links, and the window says what happened", async () => {
    const w = makeStudioWorld({ vault: { ...vault, "studio/Thread.md": "---\nblyg_kind: thread\n---\nSee [[Unpublished]] and [[Wrestling With Eels]].\n" } });
    w.deps.settings.routes = routes;
    const out = await tapStudio(w, "studio/Thread.md");
    expect(out.status, out.notices.join("\n")).toBe("published");
    const changes = w.previews.at(-1)?.changes.join("\n") ?? "";
    expect(changes).toContain("left as plain words");
  });
});
