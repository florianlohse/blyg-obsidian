// GitHub routes (blyg and plain) refuse a note that holds an AI-generated block: their site would show the tokens as text. Nothing is sent.
import { describe, expect, it } from "vitest";
import { M } from "../../src/publish/messages";
import { makeWorld, tap } from "../world";

const BLYG = "website/blyg/Note.md";
const PLAIN = "website/essays/Essay.md";
const SCOPE = "Before.\n\n[TK]impyrt claude-opus-5-5=Generated.[/TK]\n\nAfter.\n";

describe("GitHub routes and AI-generated blocks", () => {
  it("a blyg route refuses, before any request", async () => {
    const w = makeWorld({ vault: { [BLYG]: SCOPE } });
    const out = await tap(w, BLYG);
    expect(out.status).toBe("refused");
    expect(out.notices).toEqual([M.tkNotOnGithub]);
    expect(w.requests).toEqual([]);
    expect(w.commits).toEqual([]);
    expect(w.local.get(BLYG)).toBe(SCOPE);
  });

  it("a plain route refuses, before any request", async () => {
    const w = makeWorld({ vault: { [PLAIN]: `---\ntitle: T\n---\n${SCOPE}` } });
    const out = await tap(w, PLAIN);
    expect(out.status).toBe("refused");
    expect(out.notices).toEqual([M.tkNotOnGithub]);
    expect(w.commits).toEqual([]);
  });

  it("a note with the tokens only in code, or a lone placeholder, still publishes", async () => {
    const w = makeWorld({ vault: { [BLYG]: "Code `[TK]impyrt=x[/TK]` and a [TK] placeholder.\n" } });
    const out = await tap(w, BLYG);
    expect(out.status).toBe("committed");
  });
});
