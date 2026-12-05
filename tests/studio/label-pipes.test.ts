// Literal pipes in an author's labels (plan T10, spec 0.4 §10.1): "the label is everything after that pipe up to ]], so a label may itself contain a pipe". What the author wrote between
// the first pipe and ]] goes to the Studio as written, shows in the preview and in the publish confirmation as written, and is never cut at a second pipe.
import { describe, expect, it } from "vitest";
import { findDirectives } from "../../src/core/previewDirectives";
import { authoredLabel, scanStudioQuotes, translateStudioNames } from "../../src/studio/text";
import { spanLabel } from "../../src/tangle/analyse";
import { STUDIO_ORIGIN, idOf } from "./fake-studio";
import { makeStudioWorld, tapStudio } from "./world";

const ID = "7c9wk2n4h6q1x8v0z3m5rjy2ke";
const LABELS = ["a | b", "a|b|c", "| leading", "trailing |", "x || y", "a ] b | c", "a [b] | c", "plain label"];

describe("a label with literal pipes", () => {
  for (const label of LABELS) {
    it(`${JSON.stringify(label)}: the preview, the publish scan and the wire text read it as written`, () => {
      const line = `![[${ID} | ${label}]]`;
      expect(findDirectives(`${line}\n> a passage\n`)[0]?.label).toBe(label.trim()); // the reply preview
      expect(scanStudioQuotes(`${line}\n> a passage`).quotes[0]?.label).toBe(authoredLabel(label)); // the publish confirmation
      expect(authoredLabel(label)).toBe(label.trim());
    });
  }
  it("a label is cut only at ]], which is spelled ] ] as the Studio does; line breaks and runs of spaces are flattened", () => {
    expect(authoredLabel("a ]] b")).toBe("a ] ] b");
    expect(authoredLabel("a\n  b | c")).toBe("a b | c");
    expect(authoredLabel("x".repeat(150)).length).toBeLessThanOrEqual(100);
    expect(scanStudioQuotes(`![[${ID} | cut]] here]]`).quotes).toEqual([]);
    expect(scanStudioQuotes(`![[${ID} |]]`).quotes[0]?.label).toBeNull();
  });
  it("a tangle span's label keeps its bars", () => {
    expect(spanLabel("first | second words")).toBe("first | second words");
  });
});

describe("an inline [[Note|text]] with a pipe in the text goes out with the text as written", () => {
  it("[[Fragment one|my | label]] becomes [[id | my | label]]", async () => {
    const w = makeStudioWorld({ vault: { "studio/Fragment one.md": "A first thought.\n", "studio/Thread.md": "---\nblyg_kind: thread\n---\nMy answer.\n" } });
    expect((await tapStudio(w, "studio/Fragment one.md")).status).toBe("published");
    const id = idOf(1);
    const ctx = { vault: w.deps.vault, routes: w.deps.settings.routes, fromPath: "studio/Thread.md", origin: STUDIO_ORIGIN, fragmentCharCap: 800 };
    const out = translateStudioNames("See [[Fragment one|my | label]] and [[Fragment one|plain]].", ctx);
    expect(out.problems).toEqual([]);
    expect(out.text).toBe(`See [[${id} | my | label]] and [[${id} | plain]].`);
    // and the scan of that wire text reads the label back as written
    expect(scanStudioQuotes(`![[${id} | my | label]]`).quotes[0]?.label).toBe("my | label");
  });
});
