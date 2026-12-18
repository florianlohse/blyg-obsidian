// Previous / Next in an open post, and the counter next to the read mark. Kept out of ReaderView.ts (its size is capped). One rule: Next and Previous walk ALL the posts of the list
// the open post was opened from, in that list's order, whatever the entry point. From the digest that list is the Daily's page top to bottom (every story's posts, then the
// singles, read ones included); from the feed it is the feed as it is shown (its order, filter or Saved view). The counter counts that same list and names it ("Digest 4 of 12").
import { heldSectionOf } from "../digest/placement";
import { isUnread, type ReadingPost } from "../studio/reading";

const keyOf = (p: ReadingPost): string => `${p.subscriptionId}/${p.remoteId}`;

export type StepMode = "digest" | "feed";

export interface Step {
  keys: string[];
  at: number;
  /** Which list the walk is in: the Daily's order or the feed's. */
  mode: StepMode;
  /** The heading of the Daily the open post is under ("Garden", "Top stories"), when the page drew sections; the counter names it. */
  section?: string;
  /** Unread only is on: the indexes (into `keys`) that Previous and Next go to, null when no unread post lies that way. Absent: the plain neighbours. */
  to?: { prev: number | null; next: number | null };
  /** Unread only is on: how many posts of the walk are unread, and the open post's place among them (null while it is itself read). */
  unread?: { total: number; at: number | null };
  /** How many posts of the walk are unread, whichever way the switch is: the "Unread N" segment always shows this one number. */
  unreadTotal?: number;
}

/** The index Previous (-1) or Next (1) goes to from where the open post is, or null when there is none that way. */
export const stepTarget = (w: Step, delta: 1 | -1): number | null => {
  if (w.to) return delta > 0 ? w.to.next : w.to.prev;
  const i = w.at + delta;
  return i >= 0 && i < w.keys.length ? i : null;
};

export interface SkipStore {
  get(): boolean;
  set(on: boolean): void;
}

/** The Daily's posts in the order the page shows them, handed to the reader when a post is opened from the digest. */
export class DigestWalk {
  private posts: ReadingPost[] = [];
  /** Where "Unread only" (stored as `skipRead`) is kept (the plugin's settings, so it survives a restart); without one it lives only in this object. */
  store: SkipStore | null = null;
  private local = false;
  /** "Unread only" (the Daily's post view): Previous and Next pass over posts already read. Off to begin with. */
  get skipRead(): boolean {
    return this.store ? this.store.get() : this.local;
  }
  set skipRead(on: boolean) {
    this.local = on;
    this.store?.set(on);
  }
  set(posts: readonly ReadingPost[] | null): void {
    const seen = new Set<string>();
    this.posts = (posts ?? []).filter((p) => !seen.has(keyOf(p)) && !!seen.add(keyOf(p)));
  }
  clear(): void {
    this.set(null);
  }
  /** Where `p` is in the digest's order, or null when no digest list is held or `p` is not on it. */
  where(p: ReadingPost, live: (q: ReadingPost) => ReadingPost = (q) => q): Step | null {
    const keys = this.posts.map(keyOf);
    const at = keys.indexOf(keyOf(p));
    if (at < 0) return null;
    return buildStep(keys, at, "digest", this.posts.map((q) => isUnread(live(q))), this.skipRead, heldSectionOf(this.posts[at]?.remoteId ?? ""));
  }
  post(key: string): ReadingPost | null {
    return this.posts.find((q) => keyOf(q) === key) ?? null;
  }
}

/**
 * The ONE place a walk's position is made, for the Daily's order and the feed's alike (the open post's header is one view; only the list and a few words differ).
 * `open`: per key, whether that post is unread. `skip`: "Unread only" is on (Previous and Next pass over read posts).
 */
export function buildStep(keys: string[], at: number, mode: StepMode, open: boolean[], skip: boolean, section?: string): Step {
  const step: Step = { keys, at, mode, unreadTotal: open.filter(Boolean).length, ...(section ? { section } : {}) };
  if (!skip) return step;
  const before = open.slice(0, at).lastIndexOf(true);
  const after = open.indexOf(true, at + 1);
  return { ...step, to: { prev: before < 0 ? null : before, next: after < 0 ? null : after }, unread: { total: step.unreadTotal ?? 0, at: open[at] ? open.slice(0, at + 1).filter(Boolean).length : null } };
}

/** Per key of a walk, whether its post is unread now (a key whose post is not held counts as read). */
export function unreadOf(keys: readonly string[], posts: readonly ReadingPost[], live: (q: ReadingPost) => ReadingPost): boolean[] {
  const byKey = new Map(posts.map((q) => [keyOf(q), q] as const));
  return keys.map((k) => { const q = byKey.get(k); return q ? isUnread(live(q)) : false; });
}

export interface StepHooks {
  button(parent: HTMLElement, text: string, run: () => void | Promise<void>, opts: { cls?: string; disabled?: boolean; title?: string; icon?: string; label?: string; pressed?: boolean }): HTMLButtonElement;
  addIcon(el: HTMLElement, icon: string): void;
  /** Open the neighbour; `markRead`: the open one counts as read first (a long press on Next). */
  step(delta: 1 | -1, markRead: boolean): Promise<void>;
}

const LONG_PRESS_MS = 500;

/** Previous (left end of the thumb row) and Next (moved to the right end of the header's second row). A tap steps; holding Next marks the open post read and goes on. */
export function drawSteps(row: HTMLElement, where: Step, h: StepHooks): void {
  const what = where.mode === "digest" ? "digest" : "feed";
  const steps = row.createDiv({ cls: "blyg-reader-steps" });
  const prev = h.button(steps, "", () => h.step(-1, false), { cls: "blyg-reader-step blyg-reader-step-prev", disabled: stepTarget(where, -1) === null, title: `The post before this one in the ${what}` });
  h.addIcon(prev, "chevron-left");
  let longPressed = false;
  const next = h.button(steps, "", () => {
    if (longPressed) {
      longPressed = false;
      return;
    }
    return h.step(1, false);
  }, { cls: "blyg-reader-step blyg-reader-step-next", disabled: stepTarget(where, 1) === null, title: `The post after this one in the ${what}. Hold to mark this one read and go on.` });
  h.addIcon(next, "chevron-right");
  row.parentElement?.querySelector(".blyg-reader-bar-main")?.appendChild(next); // on a wide window Next stands at the right end of the second header row, Previous at its left end (the foot bar has both too); a phone shows neither here
  prev.setAttr("aria-label", "Previous");
  next.setAttr("aria-label", "Next");
  let timer = 0;
  const cancel = (): void => window.clearTimeout(timer);
  next.addEventListener("pointerdown", () => {
    longPressed = false;
    timer = window.setTimeout(() => {
      longPressed = true;
      void h.step(1, true);
    }, LONG_PRESS_MS);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) next.addEventListener(ev, cancel);
  next.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** The counter text: the mode word, the heading the post is under when the Daily has one, then the numbers ("Feed · 9 of 38", "Digest · Work and Culture · 4 of 12"). */
export function stepLabel(where: Step): { name: string; numbers: string } {
  const numbers = where.unread ? (where.unread.at === null ? `${where.unread.total} unread` : `${where.unread.at} of ${where.unread.total} unread`) : `${where.at + 1} of ${where.keys.length}`;
  return { name: where.mode === "digest" ? (where.section ? `Digest · ${where.section}` : "Digest") : "Feed", numbers };
}

/** Where the open post is in what Next and Previous walk, short, italic and muted, in the right half of the header's first row. The name of the list gives way with an ellipsis; the numbers never do. */
export function stepCount(parent: HTMLElement, where: Step): void {
  const { name, numbers } = stepLabel(where);
  const count = parent.createSpan({ cls: "blyg-reader-stepcount", attr: { "aria-label": `${name} · ${numbers}` } });
  count.createSpan({ cls: "blyg-reader-steptitle", text: name, attr: { title: name } });
  const num = count.createSpan({ cls: "blyg-reader-stepnum" });
  num.appendText(" · ");
  const [at, of] = numbers.split(" of ");
  if (of === undefined) return void num.appendText(numbers); // "3 unread": the open post is read, so it has no place among them
  num.createEl("strong", { text: at });
  num.appendText(` of ${of}`);
}

/**
 * The "Unread only" switch (the Daily's walk only): on, Previous and Next pass over read posts. It changes only how the walk steps; the open post stays. #443: it ends the LEFT group of the
 * thumb row (after the read mark and Save, which keep their places), where a thumb reaches it on a phone, not in the top row. It is a glyph button (a word would not fit beside the read mark, Save, Reply and the steps on a 320 px phone): "Unread only" is its label and title.
 */
export function skipToggle(parent: HTMLElement, where: Step, on: boolean, h: Pick<StepHooks, "button">, flip: () => void): void {
  if (where.mode !== "digest") return;
  h.button(parent, "", flip, { cls: `blyg-reader-skipread${on ? " is-on" : ""}`, icon: "list-filter", label: "Unread only", pressed: on, title: on ? "Unread only: Previous and Next go only to unread posts. Tap to walk all posts again." : "Tap to make Previous and Next go only to unread posts." });
}

/**
 * The walk switch (the Daily's and the feed's, the same one), in the top right corner of the open post's header where the counter was: "All | Unread 26", two segments, the chosen one filled. It says in words which posts Previous and Next go to
 * (one switch for both lists). One row, no extra height; the left segment is cut before the right one on a very narrow phone.
 */
export function skipSwitch(parent: HTMLElement, where: Step, on: boolean, flip: () => void): void {
  const total = where.unread?.total ?? where.unreadTotal ?? 0;
  const box = parent.createDiv({ cls: "blyg-reader-skipswitch", attr: { role: "group", "aria-label": "Previous and Next go to" } });
  const seg = (text: string, active: boolean, title: string): void => {
    const b = box.createEl("button", { cls: `blyg-reader-skipseg${active ? " is-on" : ""}`, text, attr: { "aria-pressed": String(active), title } });
    b.addEventListener("click", () => { if (!active) flip(); });
  };
  stepCount(box, where); // the place in the list (Digest · section · 4 of 12), read aloud and kept for tests; not drawn: the switch says which posts Next goes to
  seg("All", !on, "Previous and Next go to every post of the digest");
  seg(`Unread ${total}`, on, "Previous and Next go only to posts you have not read");
}
