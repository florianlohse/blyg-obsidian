// #214: what the Studio's preview says about a quote it cannot resolve, in words that tell the writer what happened and what to do. The reason texts are
// the Studio's own (seen on a real Studio, 2026-12-15: "quoted passage not found in the target's version N", "item is withdrawn", "unknown item"); any other
// reason is shown as the Studio wrote it, so a new reason is never hidden.
const PASSAGE = /^quoted passage not found in the target's version (\d+)$/i;

/** What names the quote to the writer: the label they gave it (`![[id | label]]`), else the id. */
const nameOf = (directive: string): string => {
  const inner = /^!?\[\[([^\]]*)\]\]/.exec(directive.trim())?.[1] ?? directive;
  const [id = "", label = ""] = inner.split("|").map((x) => x.trim());
  return label !== "" ? `“${label.slice(0, 40)}”` : id.slice(0, 30);
};

/** One preview problem as a line for the writer. `directive` is the quote line as written (`![[id]]`), or null when the problem belongs to the whole text. */
export function explainPreviewProblem(directive: string | null, reason: string): string {
  const what = directive ? `The quote of ${nameOf(directive)}` : "A quote";
  const passage = PASSAGE.exec(reason.trim());
  if (passage) return `${what} cannot be published: the quoted words are not in version ${passage[1]} of that item, which is the one readers see (it may have been changed since you quoted it, or the words differ). Delete the quoted lines and use “Insert quote” to pick the passage again.`;
  if (/^item is withdrawn$/i.test(reason.trim())) return `${what} cannot be published: its author has withdrawn the item, so nothing of it can be quoted. Remove the quote, or quote another item.`;
  if (/^unknown item$/i.test(reason.trim())) return `${what} cannot be published: this Studio does not know that item. Check the id, or use “Insert quote” to pick it again.`;
  return directive ? `${directive}: ${reason}` : reason;
}
