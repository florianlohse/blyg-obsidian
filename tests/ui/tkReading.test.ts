// A tiny DOM, just enough for the Reading view transform (the repo has no DOM test environment).
import { describe, expect, it } from "vitest";
import { sectionRange } from "../../src/core/tkView";
import { transformSection } from "../../src/ui/tkReading";

class N {
  parentNode: E | null = null;
  nodeType = 3;
  constructor(public nodeValue: string | null = null) {}
  get nextSibling(): N | null { const p = this.parentNode; return p ? (p.childNodes[p.childNodes.indexOf(this) + 1] ?? null) : null; }
  splitText(at: number): N {
    const v = this.nodeValue ?? "";
    this.nodeValue = v.slice(0, at);
    const n = new N(v.slice(at));
    this.parentNode?.insertBefore(n, this.nextSibling);
    return n;
  }
}
class E extends N {
  override nodeType = 1;
  childNodes: N[] = [];
  attrs: Record<string, string> = {};
  classes = new Set<string>();
  className = "";
  textContent = "";
  ownerDocument = { createElement: (t: string) => new E(t) };
  classList = { add: (...c: string[]) => c.forEach((x) => this.classes.add(x)) };
  constructor(public tagName: string) { super(null); }
  get firstChild(): N | null { return this.childNodes[0] ?? null; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  appendChild(n: N) { n.parentNode?.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  removeChild(n: N) { this.childNodes.splice(this.childNodes.indexOf(n), 1); n.parentNode = null; return n; }
  insertBefore(n: N, ref: N | null) { n.parentNode?.removeChild(n); n.parentNode = this; const i = ref ? this.childNodes.indexOf(ref) : -1; this.childNodes.splice(i === -1 ? this.childNodes.length : i, 0, n); return n; }
}
const t = (s: string) => new N(s);
const el = (tag: string, ...kids: N[]) => { const e = new E(tag); kids.forEach((k) => e.appendChild(k)); return e; };
/** The element as simple markup, to compare. */
const show = (n: N): string => (n instanceof E ? `<${n.tagName}${n.classes.size ? ` .${[...n.classes].join(".")}` : ""}${n.className ? ` .${n.className}` : ""}>${n.textContent}${n.childNodes.map(show).join("")}</${n.tagName}>` : (n.nodeValue ?? ""));
const run = (e: E, note: { text: string; from: number; to: number } | null) => transformSection(e as unknown as HTMLElement, note);

describe("Reading view transform", () => {
  it("an inline scope in one text node: tokens out, output in a span", () => {
    const md = "Say [TK]impyrt m=hello[/TK] now.";
    const p = el("p", t(md));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p>Say <span .blyg-tk-gen>hello</span> now.</p>");
    expect(p.childNodes.map((c) => (c instanceof E ? c.attrs.title : "")).join("")).toMatch(/AI · m\. Marked as generated text .*not verified/);
  });

  it("inline output with markup inside stays whole inside the span", () => {
    const md = "a [TK]impyrt=x *em* y[/TK] b";
    const p = el("p", t("a [TK]impyrt=x "), el("em", t("em")), t(" y[/TK] b"));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p>a <span .blyg-tk-gen>x <em>em</em> y</span> b</p>");
  });

  it("two inline scopes in one section", () => {
    const md = "[TK]impyrt=a[/TK] and [TK]impyrt=b[/TK]";
    const p = el("p", t(md));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p><span .blyg-tk-gen>a</span> and <span .blyg-tk-gen>b</span></p>");
  });

  it("an inline scope whose tokens sit in different elements stays as written", () => {
    const md = "x [TK]impyrt=a *b*[/TK] y";
    const p = el("p", t("x [TK]impyrt=a "), el("em", t("b[/TK]")), t(" y"));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p>x [TK]impyrt=a <em>b[/TK]</em> y</p>");
  });

  it("a block over two sections: one class on each, label first, opener in the first, closer in the last", () => {
    const md = "A\n\n[TK]impyrt m=one\n\ntwo[/TK]\n\nB";
    const s1 = el("div", el("p", t("[TK]impyrt m=one")));
    const s2 = el("div", el("p", t("two[/TK]")));
    const r1 = sectionRange(md, 2, 2);
    const r2 = sectionRange(md, 4, 4);
    run(s1, { text: md, ...r1 });
    run(s2, { text: md, ...r2 });
    expect(show(s1)).toBe("<div .blyg-tk-gen.blyg-tk-block-text><span>AI · m</span><p>one</p></div>".replace("<span>", "<span .blyg-tk-label>"));
    expect(show(s2)).toBe("<div .blyg-tk-gen.blyg-tk-block-text><p>two</p></div>");
    expect(s1.attrs.title).toMatch(/not verified/);
  });

  it("a section outside the scope is left alone", () => {
    const md = "A\n\n[TK]impyrt=x[/TK]";
    const p = el("p", t("A"));
    run(p, { text: md, ...sectionRange(md, 0, 0) });
    expect(show(p)).toBe("<p>A</p>");
    expect(p.classes.size).toBe(0);
  });

  it("never touches code", () => {
    const md = "x `[TK]impyrt=a[/TK]` y";
    const p = el("p", t("x "), el("code", t("[TK]impyrt=a[/TK]")), t(" y"));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p>x <code>[TK]impyrt=a[/TK]</code> y</p>");
  });

  it("a scope with no output is left as written", () => {
    const md = "[TK]todo[/TK]";
    const p = el("p", t(md));
    run(p, { text: md, from: 0, to: md.length });
    expect(show(p)).toBe("<p>[TK]todo[/TK]</p>");
  });

  it("without section info the element's own text is scanned", () => {
    const p = el("p", t("pre [TK]impyrt=z[/TK] post"));
    run(p, null);
    expect(show(p)).toBe("<p>pre <span .blyg-tk-gen>z</span> post</p>");
  });

  it("a note without TK is not touched", () => {
    const p = el("p", t("plain"));
    run(p, { text: "plain", from: 0, to: 5 });
    expect(show(p)).toBe("<p>plain</p>");
  });
});

describe("sectionRange", () => {
  it("gives the offsets of the lines of a section", () => {
    const text = "ab\ncd\nef";
    expect(sectionRange(text, 1, 1)).toEqual({ from: 3, to: 6 });
    expect(sectionRange(text, 0, 2)).toEqual({ from: 0, to: 8 });
    expect(sectionRange(text, 2, 2)).toEqual({ from: 6, to: 8 });
  });
});
