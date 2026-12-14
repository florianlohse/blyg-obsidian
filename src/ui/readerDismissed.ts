// #444: dismissed mentions stay reachable. On the Mentions tab a "Show dismissed" switch lists the mentions the owner hid (they are hidden in the Studio, so the list is read from there
// when the switch is first turned on) and each has Restore, which shows it again in the Studio and in the list. Dismissal stays distinct from read state. Drawing and the small state only.
import type { InboundMention } from "../studio/reading";
import { relativeTime } from "./readerFeed";
import { hostOf, mentionBadge } from "./readerMentions";
import type { ReadResult } from "./ReaderView";

/** What the reader asks of the plugin for dismissed mentions. Absent: the Mentions tab has no such switch. */
export interface DismissedHost {
  /** The mentions the owner hid, newest first; null when the Studio could not be read. */
  hiddenMentions?(): Promise<InboundMention[] | null>;
  /** Show a hidden mention again (it is shown for every client of the Studio). */
  restoreMention?(m: InboundMention): Promise<ReadResult>;
}

interface State { on: boolean; list: InboundMention[] | null; busy: boolean; note: string }
const states = new WeakMap<object, State>();
const stateOf = (host: object): State => states.get(host) ?? (states.set(host, { on: false, list: null, busy: false, note: "" }), states.get(host)!);

/**
 * Draw the switch at the top of `col` and give back what draws the dismissed list at the end of it (call it last). `redraw`: draw the tab again; `reloadMentions`: read the
 * mentions from the Studio again (after a restore).
 */
export function drawDismissed(col: HTMLElement, host: DismissedHost, redraw: () => void, reloadMentions: () => void): () => void {
  if (!host.hiddenMentions || !host.restoreMention) return () => undefined;
  const hidden = host.hiddenMentions.bind(host);
  const restore = host.restoreMention.bind(host);
  const st = stateOf(host);
  const row = col.createDiv({ cls: "blyg-reader-dismissed-switch" });
  const sw = row.createEl("button", { cls: "blyg-reader-quiet blyg-reader-dismissed-toggle", text: st.on ? "Hide dismissed" : "Show dismissed", attr: { role: "switch", "aria-checked": String(st.on), title: "List the mentions you dismissed, with a way to restore each" } });
  const load = (): void => {
    st.busy = true;
    void hidden().catch(() => null).then((list) => {
      st.busy = false;
      st.list = list;
      st.note = list === null ? "The Studio could not be reached, so the dismissed mentions could not be read." : "";
      redraw();
    });
  };
  sw.addEventListener("click", () => {
    st.on = !st.on;
    if (st.on) return load();
    redraw();
  });
  return () => {
    if (!st.on) return;
    const sec = col.createDiv({ cls: "blyg-reader-dismissed" });
    sec.createDiv({ cls: "blyg-reader-meta blyg-reader-dismissed-head", text: "Dismissed" });
    if (st.busy) return void sec.createDiv({ cls: "blyg-reader-note", text: "Reading your dismissed mentions…" });
    if (st.note) return void sec.createDiv({ cls: "blyg-reader-note", text: st.note });
    const list = st.list ?? [];
    if (list.length === 0) sec.createDiv({ cls: "blyg-reader-note", text: "No dismissed mentions." });
    for (const m of list) {
      const card = sec.createDiv({ cls: "blyg-reader-row blyg-reader-dismissed-row" });
      const who = m.sourceAuthorName ?? hostOf(m.sourceOrigin) ?? "Someone";
      const when = relativeTime(m.firstSeen, Date.now());
      card.createDiv({ cls: "blyg-reader-cardtitle", text: `${who} ${mentionBadge(m.relation)}${when ? ` · ${when}` : ""}` });
      const acts = card.createDiv({ cls: "blyg-reader-mention-actions" });
      if (m.sourcePage) acts.createEl("a", { cls: "blyg-reader-quiet", text: "Open", attr: { href: m.sourcePage } });
      const back = acts.createEl("button", { cls: "blyg-reader-quiet blyg-reader-restore", text: "Restore", attr: { title: "Show this mention in your list again" } });
      back.addEventListener("click", () => {
        back.disabled = true;
        void restore(m).catch((): ReadResult => ({ ok: false, message: "The Studio could not be reached, so the mention was not restored." })).then((done) => {
          if (done.ok) {
            st.list = (st.list ?? []).filter((x) => x.id !== m.id);
            st.note = "";
            redraw();
            reloadMentions();
          } else {
            st.note = done.message;
            redraw();
          }
        });
      });
    }
  };
}
