// AI-generated blocks ([TK]impyrt <model>=…[/TK]) through a Studio route: the text goes out unchanged (the Studio strips, wraps and writes generated[]),
// malformed or empty scopes are refused before any request, the fragment cap counts the text without the grammar, and a pulled copy keeps the grammar.
import { describe, expect, it } from "vitest";
import { M } from "../../src/publish/messages";
import { prepareStudioText, panelLines } from "../../src/studio/text";
import { makeStudioWorld, tapStudio, tapStudioPull } from "./world";

const NOTE = "studio/Note.md";
const BLOCK = "Intro words.\n\n[TK]impyrt claude-opus-5-5=Generated paragraph one.\n\nParagraph two = fine.[/TK]\n\nOutro, with an inline [TK]impyrt=bit[/TK] too.";

describe("publish with AI-generated blocks", () => {
  it("sends the text unchanged: the grammar is on the wire for the Studio to strip", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: `${BLOCK}\n` } });
    const out = await tapStudio(w, NOTE);
    expect(out.status).toBe("published");
    const created = [...w.studio.items.values()][0];
    expect(created?.content_md).toBe(BLOCK.replace(/\n(Generated|Paragraph two)/g, "\n$1"));
    expect(created?.content_md).toContain("[TK]impyrt claude-opus-5-5=Generated paragraph one.");
    expect(created?.content_md).toContain("fine.[/TK]");
  });

  it("an unterminated scope is refused before any request", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Text\n\n[TK]impyrt=never closed\n" } });
    const out = await tapStudio(w, NOTE);
    expect(out.status).toBe("refused");
    expect(out.notices[0]).toContain("not well formed");
    expect(out.notices[0]).toContain("line 3");
    expect(w.studio.seen).toEqual([]);
    expect(w.local.get(NOTE)).toBe("Text\n\n[TK]impyrt=never closed\n");
  });

  it("a nested scope and an unmatched [/TK] are refused before any request", async () => {
    for (const body of ["[TK]impyrt=a [TK]impyrt=b[/TK] c[/TK]\n", "Hello [/TK] there\n"]) {
      const w = makeStudioWorld({ vault: { [NOTE]: body } });
      const out = await tapStudio(w, NOTE);
      expect(out.status, body).toBe("refused");
      expect(w.studio.seen, body).toEqual([]);
    }
  });

  it("a scope with no text is refused before any request, with the line", async () => {
    for (const body of ["Intro\n\n[TK]write a haiku[/TK]\n", "Intro\n\n[TK]impyrt claude-opus-5-5=[/TK]\n"]) {
      const w = makeStudioWorld({ vault: { [NOTE]: body } });
      const out = await tapStudio(w, NOTE);
      expect(out.status, body).toBe("refused");
      expect(out.notices[0]).toBe(M.tkEmpty([3]));
      expect(w.studio.seen, body).toEqual([]);
    }
  });

  it("a [TK] in code is text and publishes", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Write `[TK]impyrt=x[/TK]` like this.\n" } });
    expect((await tapStudio(w, NOTE)).status).toBe("published");
  });
});

describe("prepareStudioText with scopes", () => {
  const ctx = (w: ReturnType<typeof makeStudioWorld>) => ({ vault: w.deps.vault, routes: w.deps.settings.routes, fromPath: NOTE, origin: "https://studio.example/", fragmentCharCap: 1000 });

  it("returns the text as written (no grammar change, no extra breaks inside a scope's paragraph)", () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "x\n" } });
    const text = "A\n\n[TK]impyrt m=one two three[/TK]\n\nB";
    const draft = prepareStudioText(text, "fragment", ctx(w));
    expect(draft.problems).toEqual([]);
    expect(draft.contentMd).toBe(text);
  });

  it("a [[Note]] link inside a scope is translated like anywhere else", () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "x\n", "studio/Other.md": "---\nblyg_origin: https://studio.example/\nblyg_id: 0123456789abcdefghjkmnpqrs\nblyg_version: 1\n---\nhi\n" } });
    const draft = prepareStudioText("[TK]impyrt=see [[Other]] here[/TK]", "fragment", ctx(w));
    expect(draft.problems).toEqual([]);
    expect(draft.contentMd).toBe("[TK]impyrt=see [[0123456789abcdefghjkmnpqrs]] here[/TK]");
  });

  it("the fragment cap counts the text without the grammar (as the Studio does)", () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "x\n" } });
    const body = "x".repeat(990);
    const wrapped = `[TK]impyrt claude-opus-5-5=${body}[/TK]`; // 990 words, 38 characters of grammar
    expect(wrapped.length).toBeGreaterThan(1000);
    expect(prepareStudioText(wrapped, "fragment", ctx(w)).problems).toEqual([]);
    expect(prepareStudioText(`[TK]impyrt=${"x".repeat(1001)}[/TK]`, "fragment", ctx(w)).problems.map((p) => p.kind)).toEqual(["too-long"]);
  });

  it("the panel says each problem in a line", () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "x\n" } });
    const draft = prepareStudioText("a\n[TK]impyrt=x", "thread", ctx(w));
    expect(panelLines(draft.problems)).toEqual(["Line 2: AI-generated block: unterminated scope (missing [/TK])."]);
    expect(panelLines(prepareStudioText("[TK]todo[/TK]", "thread", ctx(w)).problems)).toEqual(["Line 1: an AI-generated block with no text (the Studio would refuse it)."]);
  });

  it("blyg_breaks: join leaves the scope alone", () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "---\nblyg_breaks: join\n---\nx\n" } });
    const text = "[TK]impyrt=line one\nline two[/TK]";
    expect(prepareStudioText(text, "thread", ctx(w)).contentMd).toBe(text);
  });
});

describe("round trip with the Studio's copy", () => {
  it("pulling a working copy with a scope keeps the grammar in the note, and a re-publish sees no change", async () => {
    const w = makeStudioWorld({ vault: { [NOTE]: "Hello.\n" } });
    const first = await tapStudio(w, NOTE);
    expect(first.status).toBe("published");
    const id = first.id ?? "";
    w.studio.editThere(id, "Edited\n\n[TK]impyrt gpt-6.2-sol=pasted words[/TK]");
    expect((await tapStudioPull(w, NOTE)).status).toBe("published");
    expect(w.local.get(NOTE)).toContain("[TK]impyrt gpt-6.2-sol=pasted words[/TK]");
    const again = await tapStudio(w, NOTE);
    expect(again.notices.join(" ")).not.toMatch(/not well formed|no text/);
  });
});
