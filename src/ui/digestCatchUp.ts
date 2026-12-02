// The Daily's catch-up line (src/digest/catchUp.ts): under the masthead's meta line, hidden when there is nothing to catch up on.
//   one blyg:   "Catch up: N earlier posts from <blyg>, new to you · Open in Feed"
//   several:    "Catch up: <blyg> N, <blyg> M · and K more blygs", each name opening the Feed for that blyg.
import { CATCH_UP_NAMES, type CatchUpBlyg } from "../digest/catchUp";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function drawCatchUp(into: HTMLElement, items: readonly CatchUpBlyg[], open: (blyg: { id: string; name: string }) => void): void {
  const first = items[0];
  if (!first) return;
  const line = into.createDiv({ cls: "blyg-daily-meta blyg-daily-catchup" });
  const go = (text: string, b: CatchUpBlyg, title: string): void => {
    const btn = line.createEl("button", { cls: "blyg-daily-link", text, attr: { title } });
    btn.addEventListener("click", () => open({ id: b.id, name: b.name }));
  };
  if (items.length === 1) {
    line.createSpan({ text: `Catch up: ${plural(first.n, "earlier post", "earlier posts")} from ${first.name}, new to you · ` });
    go("Open in Feed", first, `Show only ${first.name} in the Feed`);
    return;
  }
  line.createSpan({ text: "Catch up: " });
  items.slice(0, CATCH_UP_NAMES).forEach((b, i) => {
    if (i > 0) line.createSpan({ text: ", " });
    go(`${b.name} ${b.n}`, b, `Show only ${b.name} in the Feed`);
  });
  const more = items.length - CATCH_UP_NAMES;
  if (more > 0) line.createSpan({ text: ` · and ${plural(more, "more blyg", "more blygs")}` });
}
