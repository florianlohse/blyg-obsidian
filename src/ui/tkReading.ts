// "AI-generated blocks" in Reading view (feature `tk`): a post processor takes the TK grammar out of the rendered text and gives the generated text the reader's look.
// The whole note text (from `getSectionInfo`) says which scopes a rendered section belongs to, so a block over several paragraphs comes out as one block. When the
// section's place in the note is not known (an embed, a hover preview, an export) the element's own text is scanned for whole scopes instead. Code is never touched.
// A token that cannot be found whole in one text node, or an inline scope whose tokens sit in different elements, stays as written: nothing is hidden that could
// mislead. A scope with no output is left as written in Reading view.
import { TK_TITLE, tkReadingScopes, type TkReadingScope } from "../core/tkView";

const SKIP = new Set(["CODE", "PRE", "SCRIPT", "STYLE"]);
const CLOSER = "[/TK]";

/** The text nodes of `el`, in order, outside code. */
function textNodes(el: Node): Text[] {
  const out: Text[] = [];
  const walk = (n: Node): void => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) out.push(c as Text);
      else if (c.nodeType === 1 && !SKIP.has((c as Element).tagName.toUpperCase())) walk(c);
    }
  };
  walk(el);
  return out;
}

/** Cut the first (or last) whole occurrence of `token` out of one text node. */
function cut(nodes: Text[], token: string, last: boolean): void {
  for (const n of last ? [...nodes].reverse() : nodes) {
    const v = n.nodeValue ?? "";
    const at = last ? v.lastIndexOf(token) : v.indexOf(token);
    if (at !== -1) {
      n.nodeValue = v.slice(0, at) + v.slice(at + token.length);
      return;
    }
  }
}

function labelEl(doc: Document, text: string): HTMLElement {
  const span = doc.createElement("span");
  span.className = "blyg-tk-label";
  span.textContent = text;
  span.setAttribute("title", TK_TITLE);
  span.setAttribute("aria-label", TK_TITLE);
  return span;
}

function applyBlock(el: HTMLElement, item: TkReadingScope, startsHere: boolean, endsHere: boolean): void {
  el.classList.add("blyg-tk-gen", "blyg-tk-block-text");
  el.setAttribute("title", TK_TITLE);
  const nodes = textNodes(el);
  if (startsHere) {
    cut(nodes, item.opener, false);
    el.insertBefore(labelEl(el.ownerDocument, item.label), el.firstChild);
  }
  if (endsHere) cut(nodes, CLOSER, true);
}

/** An inline scope whose opener and closer are text in the same parent element: tokens out, everything between them in a `span.blyg-tk-gen`. */
function applyInline(el: HTMLElement, item: TkReadingScope): void {
  const nodes = textNodes(el);
  const open = item.opener;
  const firstIdx = nodes.findIndex((n) => (n.nodeValue ?? "").includes(open));
  const first = nodes[firstIdx];
  if (!first) return;
  const openAt = (first.nodeValue ?? "").indexOf(open);
  // The first closer after the opener (scopes are handled in document order, so an earlier scope's tokens are already gone).
  const closeIdx = nodes.findIndex((n, i) => i >= firstIdx && (n.nodeValue ?? "").indexOf(CLOSER, i === firstIdx ? openAt + open.length : 0) !== -1);
  const closeNode = nodes[closeIdx];
  const parent = first.parentNode;
  if (!closeNode || !parent || closeNode.parentNode !== parent) return;
  // Split: [before] [opener] [output …] [closer] [after]; the opener and the closer are dropped.
  const opener = first.splitText(openAt);
  const outputHead = opener.splitText(open.length);
  parent.removeChild(opener);
  const tailNode = closeNode === first ? outputHead : closeNode;
  const closer = tailNode.splitText((tailNode.nodeValue ?? "").indexOf(CLOSER));
  closer.splitText(CLOSER.length);
  parent.removeChild(closer);
  const span = el.ownerDocument.createElement("span");
  span.className = "blyg-tk-gen";
  span.setAttribute("title", `${item.label}. ${TK_TITLE}`);
  parent.insertBefore(span, outputHead);
  for (let n: ChildNode | null = outputHead; n; ) {
    const next: ChildNode | null = n === tailNode ? null : n.nextSibling;
    span.appendChild(n);
    n = next;
  }
}

/** Reading view: transform one rendered section. `note` is the whole note text and the section's range in it; null scans the element's own text. */
export function transformSection(el: HTMLElement, note: { text: string; from: number; to: number } | null): void {
  const own = note ?? ((): { text: string; from: number; to: number } => {
    const text = textNodes(el).map((n) => n.nodeValue ?? "").join("");
    return { text, from: 0, to: text.length };
  })();
  for (const { item, startsHere, endsHere } of tkReadingScopes(own.text, own.from, own.to)) {
    if (item.scope.output === null) continue;
    if (item.scope.block) applyBlock(el, item, startsHere, endsHere);
    else if (startsHere && endsHere) applyInline(el, item);
  }
}
