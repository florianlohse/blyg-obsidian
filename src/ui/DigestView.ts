// The Daily: today's digest, drawn as a newspaper. Drawing only; what goes where is decided in src/digest.
// Posts are other people's words: everything is put on the page with createEl({ text }) (textContent), never as HTML, and nothing is written to the vault.
import { ItemView, type WorkspaceLeaf } from "obsidian";
import { postTime, type Cluster } from "../digest/cluster";
import type { Outcome, Written } from "../digest/llm";
import { leadCount, OTHER_NAME, type Section } from "../digest/sections";
import { buildDaily, type Correction, type DailyModel } from "../digest/daily";
import { NOTES_PER_DRAW } from "../digest/changeNotes";
import { plainGrouped, type Grouped } from "../digest/stable";
import { nothingToWriteNote } from "../digest/writeNote";
import { GROUPING_NOTE, previewOf, summarizeRest } from "../digest/layout";
import { authorOf, authorsLine, keywordsOf } from "../digest/storyMeta";
import { editionLabel, mastheadDate } from "../digest/window";
import { kickerOf } from "../digest/kicker";
import { registerOpen, take as takeCross, tapped as crossTapped } from "../app/crossRefresh";
import { awaitingState, type AwaitState } from "../digest/awaiting";
import { earned, explicitGroups, projectPast } from "../digest/storyRules";
import { isReplyToMine } from "./readerFeed";
import { WINDOW_BY_CREATED } from "../digest/windowRule";
import { earlierParent } from "../digest/earlierContext";
import { returningStories, type ReturningStory } from "../digest/returning";
import { applySourceFilter, hiddenSources, setHiddenSources, sourceKey, sourcesOf, type SourceCount } from "../digest/sourceFilter";
import type { SeenVersion } from "../digest/versionMap";
import { coverageNote, type Coverage } from "../digest/editionPosts";
import { inputReadDue, newEditionReadDue } from "../digest/inputRead";
import { missingNote, type Unresolved } from "../app/readerMissing";
import { byNewestPost, drawnSections, type Drawn } from "../digest/order";
import { IMAGE_POST, byLine, contentLine, topicOf } from "../digest/singleLine";
import { isImageOnly } from "../digest/quotes";
import { markable, realSleep, unmarkable, sharedMarks, watchMarks, type MarkQueue } from "../digest/markQueue";
import { forgetScroll, recalledScroll, rememberScroll, scrollKey, setStoryUnfolded, storyUnfolded, takeJump } from "../digest/scrollMemory";
import { CATCH_ALL, mergeCatchAll } from "../digest/catchAll";
import { drawToc, type TocEntry } from "./DigestToc";
import { addStoryMark } from "./storyOpen";
import { MIXED_BAG, TOP_STORIES, sectionLabel } from "../digest/labels";
import { quickPost, quickStory } from "./quickMenu";
import { setReaderMode } from "./readerMode";
import { drawBar } from "./DigestBar";
import { drawNewMarker } from "./newMarker";
import { groupHeading } from "../digest/groupHeading";
import { drawnWhereOf, liveFacts } from "../digest/checkWhy";
import { publishPlacement } from "../digest/placement";
import { isUnread, type InboundMention, type ReadingPost } from "../studio/reading";
import type { PastEdition } from "../digest/history";
import { CAPPED_NOTE } from "../digest/history";
import { drawPast, type EditionEntry } from "./DigestPast";
import { drawDigestMenu, type DigestMenu } from "./digestMenu";
import type { PageFacts } from "../digest/report";
import { listFactsOf, postFactsOf } from "../digest/reportFacts";
import { drawStoryMark, keepSavedMark, storyReadLook } from "./digestStory";
import type { ShelfFacade, ShelfResult } from "../app/shelfService";
import { drawGlyph, drawPostStatus, drawStatusMark } from "./readMark";
import { drawSaving } from "./savingLine";
import type { ReaderFont } from "./readerFonts";
import { drawImageMark, drawPhoto, type PhotoCounts, type PhotoSize, type PhotoSource } from "./digestPhoto";
import { photosOf } from "../digest/photos";

/** When the last automatic read for missing inputs started (the session; the view is rebuilt on every return from the Feed). */
let lastInputRead: number | null = null;
/** The edition for which the page already updated itself on open (#426), this session. */
let newEditionDone: number | null = null;
/** For tests: forget the throttle. */
export const forgetInputRead = (): void => void ((lastInputRead = null), (newEditionDone = null));

export const BLYG_DAILY_VIEW = "blyg-daily";

export interface DigestHost {
  /** The reader's saved list and when it was saved, or null when there is none (the reader has not been opened, or the list is too old). */
  loadList(): Promise<{ posts: ReadingPost[]; mentions: InboundMention[]; savedAt: number } | null>;
  /** Refresh, the feed's action (src/app/readerRefresh.ts): ask the Studio to fetch, read the list once, keep it. No AI request here (the digest's Refresh may write texts afterwards, see `ai.autoOn`). Absent: Refresh reads the saved list again. */
  refresh?(o: { held: { posts: ReadingPost[]; mentions: InboundMention[] } | null; alive: () => boolean; status: (text: string) => void }): Promise<{ ok: true; coverage?: Coverage; list: { posts: ReadingPost[]; mentions: InboundMention[] }; note?: string } | { ok: false; message: string; cancelled?: true }>;
  /** The current edition for these posts (src/digest/editionHost.ts): its window, and the stories and Mixed bag it has settled. Absent `id`/`grouped`: group the window afresh. */
  edition(posts: readonly ReadingPost[]): Promise<{ missing?: number; missingRefs?: Array<{ id: string; sub: string }>; win?: number; id?: number; since: number; until: number; grouped?: Grouped; checking?: true; auto?: { note?: string }; usage?: { tokens: number; cost: number | null }; editor?: string }>;
  /** The edition's posts for this list: the list's plus the posts only this device's file still holds (src/digest/editionPosts.ts), so the saved list's 200 cannot take posts out of the edition. Absent: the list alone. */
  retain?(posts: readonly ReadingPost[]): Promise<{ posts: ReadingPost[]; retainedOnly: number }>;
  /** Fetch posts the edition names and this device does not hold from the Studio by id (src/app/readerMissing.ts); what arrives is kept in the cache. Absent: the Daily only re-reads the list. */
  fetchMissing?(refs: ReadonlyArray<{ id: string; sub: string }>): Promise<{ posts: ReadingPost[]; unresolved: Unresolved[] } | null>;
  /** What the last walk down to the window's start found (null: none made). */
  coverage?(): Promise<Coverage | null>;
  /** Note the versions of the posts just read (which version this device has seen, and when it first saw it: src/digest/versionMap.ts) and answer with the lookup that dates corrections. Absent: corrections follow the reader alone. */
  versions?(posts: readonly ReadingPost[]): Promise<(id: string) => SeenVersion | undefined>;
  /** The hamburger menu (ui/digestMenu.ts): Digest time, Show what the digest sent, Copy a report, Advanced reader settings and the month's billing line. Absent: an empty menu. */
  menu?: DigestMenu;
  /** The saved past editions, newest first (src/digest/history.ts). Absent: no history. */
  history?(): Promise<{ editions: PastEdition[]; capped: boolean }>;
  /** The reader's font setting; the digest's type follows it. */
  font(): ReaderFont;
  /** The Daily's thumbnails (ui/digestPhoto.ts): the setting "Pictures in the Daily" and the owner's Studio origin. Absent: no thumbnails, as before. */
  photos?: PhotoSource;
  /** Open a post in the reader, in this leaf, like a feed card; the reader's Back returns to the digest. `order`: every post of the page, top to bottom (what Next and Previous walk). */
  openPost(post: ReadingPost, leaf: WorkspaceLeaf, order?: readonly ReadingPost[], opts?: { unreadOnly?: boolean }): Promise<void>;
  /** Show the reader's feed in this leaf. */
  showFeed(leaf: WorkspaceLeaf): Promise<void>;
  openWeb(url: string): void;
  /** The change note of a revised post (src/digest/changeNotes.ts: read lazily, once per item and version); "" when there is none. Absent: no lookup. */
  changeNote?(post: ReadingPost): Promise<string>;
  /** Mark one post read in the Studio by the reader's own path (permission `reading:state`). Absent: the digest has no "Mark read" buttons. */
  markRead?(post: ReadingPost): Promise<{ ok: boolean; message?: string }>;
  /** Reply to a post by the reader's own path (a new reply thread). Absent: the quick menu has no Reply. */
  replyTo?(post: ReadingPost): Promise<void>;
  /** The ids of the owner's own items: a post that answers one of them carries the Feed's "reply to you" look (#423). Absent: no mark. */
  ownIds?(): Promise<ReadonlySet<string>>;
  /** The shelf (SH1): the quick menu's "Save for later" / "Remove from saved". Absent: no such entry. */
  shelf?: ShelfFacade;
  /** Mark one post unread again by the reader's own path (same permission). Absent: the read symbol only marks. */
  markUnread?(post: ReadingPost): Promise<{ ok: boolean; message?: string }>;
  /** The muted lines under the masthead (who made the edition, synced from n devices, waiting for sync); also reads the synced files again. */
  syncLines?(editionId: number | null): Promise<string[]>;
  /** Called when a file of another device changed what the Daily would show; returns the unsubscribe. */
  watchSync?(fn: () => void): () => void;
  /** The optional AI layer (src/digest/llm.ts); absent or `enabled()` false: the Daily is the deterministic list only. */
  ai?: {
    enabled(): boolean;
    cached(clusters: readonly Cluster[]): Promise<Array<Written | null>>;
    /** The sections kept for these stories and single posts (the Mixed bag). */
    /** True once, when the digest should write itself now (setting on, consent given, not tried for this edition); it also marks the edition as tried. */
    autoDue?(clusters: readonly Cluster[]): Promise<boolean>;
    /** True when Refresh may write the missing texts by itself: the AI layer on, "Write the digest automatically" on, and consent recorded for the provider's host. Absent: false (Refresh never sends). */
    autoOn?(): Promise<boolean>;
    cachedSections?(clusters: readonly Cluster[], singles: readonly ReadingPost[]): Promise<Section[] | null>;
    /** Write the digest. `resort`: sort every story and single post into sections again (otherwise only new ones are added to the existing sections). */
    write(clusters: readonly Cluster[], singles: readonly ReadingPost[], opts?: { resort?: boolean; auto?: boolean }): Promise<Outcome>;
  };
}

/** The header's one update action (the refresh icon): what it does and costs, in its title. */
const SAVED_TITLE = "Saved"; // #477
const REFRESH_HINT = "Fetches new posts from your blygs and groups them. Writes the missing texts only if “Write the digest automatically” is on (uses tokens).";
/** The refresh's states, said in the line under the date (the meta line). One short line each: it must not wrap and push the page down. */
const FETCHING = "Fetching new posts…";
const WRITING = "Writing the texts…";
const AI_OFF = "AI off: grouped, texts not written";
const AI_OFF_INDICATOR = "AI off · plain digest, grouped by rules, no texts written";
const COULD_NOT_CHECK = "Could not check your blygs.";
/** An edition page with none of the day's posts on this device: before any Refresh it says what to do (the Refresh does everything else), while one runs it says it is loading. */
const EMPTY_PROMPT = "None of today's posts are on this device yet. Tap Refresh to load them.";
const EMPTY_LOADING = "Loading today's posts…";
const EMPTY_NOTHING = "Nothing new in this edition yet.";
const stamp = (t: number): string => new Date(t).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
const timeOnly = (t: number): string => new Date(t).toLocaleTimeString(undefined, { timeStyle: "short" });
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** The stories the page draws: the front page's (the only ones asked of the model) and the later stories whose saved text it keeps (`kept`). */
const storiesOf = (m: DailyModel): Cluster[] => (m.kept.length > 0 ? [...m.front, ...m.kept] : m.front);
/** The posts in these stories (what a heading's counter says: posts, not stories). */
const postsIn = (stories: readonly Cluster[]): number => stories.reduce((k, c) => k + c.posts.length, 0);

export class BlygDailyView extends ItemView {
  private written: Array<Written | null> = [];
  private sections: Section[] | null = null;
  private note = "";
  private busy = false;
  private past: PastEdition[] = [];
  private pastCapped = false;
  private viewing: number | null = null;
  private byId = new Map<string, ReadingPost>();
  /** The section boxes drawn now, by name (the table of contents and the reader's chip scroll to them), and the section a chip asked for. */
  private sectionEls = new Map<string, HTMLElement>();
  private wantSection: string | null = null;
  /** The edition the page shows now (today's), for the unfold memory. */
  private edition: number | null = null;
  /** The page whose scroll position is kept (an edition's id, see digest/scrollMemory.ts); null until something is drawn. */
  private drawnKey: string | null = null;
  /** The posts of the page as drawn, top to bottom: every story's posts, the singles, the rest and the changes, each once. Opening a post hands it to the reader as the list Next and Previous walk. */
  private order: ReadingPost[] = [];
  /** Repainters of the "read" look of what is drawn (a card dims, a button goes) when a mark changes; filled while drawing. */
  private readPainters: Array<() => void> = [];
  /** Repainters of the saved mark of the rows drawn (the shelf is read after the page is drawn, and a quick menu can change it). */
  private savedPainters: Array<() => void> = [];
  /** Where the Saved section is drawn (#477): at the end of today's page. */
  private savedSlot: HTMLElement | null = null;
  private markStatus: HTMLElement | null = null;
  /** How many shelf writes are in flight: the status line says "Saving…" while it is above zero. */
  private saving = 0;
  /** The meta line under the date, and what it says: the edition's count (`idle`), a message after it (`note`), or, while a Refresh runs and after it, the Refresh's own state (`line`; `busy`: a spinner). */
  private idle = "";
  private modelNow: DailyModel | null = null;
  /** #195: the edition's model before the source filter, its sources, and how many posts the filter took off the page. */
  private fullModel: DailyModel | null = null;
  private sourceList: SourceCount[] = [];
  private filteredOut = 0;
  private line: { text: string; busy: boolean } | null = null;
  /** The sticky bar's menu: folded until the person opens it (kept over redraws). */
  private bar: { open: boolean; editionsOpen?: boolean } = { open: false };
  /** The contents of the page being drawn: one entry per heading, pushed by section() as the heading is drawn, so the contents can never differ from the page. */
  private toc: TocEntry[] = [];
  /** The list the page was made from (kept so Refresh merges into it), and the posts drawn last: what a refresh adds is marked "new". */
  private list: { posts: ReadingPost[]; mentions: InboundMention[] } | null = null;
  private shown: Set<string> | null = null;
  private added = new Set<string>();
  /** The owner's own item ids (#423), read once the Daily is open; a post that answers one of them is marked like the Feed's. */
  private mineIds: ReadonlySet<string> = new Set();
  /** Reading the list or a Refresh is going: the Refresh buttons show it and ignore a second tap. `runs` replaces a Refresh that a newer open has overtaken. */
  private working = false;
  private runs = 0;
  private refreshBtns: HTMLElement[] = [];
  /** The lines under the masthead about the synced files, and the unsubscribe of the watch on them. */
  private syncText: string[] = [];
  /** True while the edition is not made yet because another device may still be delivering it: no automatic write then. */
  private checking = false;
  /** Posts the edition's record names that this device does not hold, as of the last model. */
  private missingInputs = 0;
  /** Posts the edition names that could not be fetched by id at the last open, and why (reader sync phase 4). */
  private unresolved: Unresolved[] = [];
  private unwatchSync: (() => void) | null = null;
  /** For the report's I6 check: when a change of another device was last seen, when the page was last painted, when the list was saved, and the last time given (so two events never share a time). */
  private changeSeen: number | null = null;
  private painted: number | null = null;
  /** When the read began that the last paint drew from (a model's read start is kept by the model: a paint of an older model is from that older read). */
  private paintedFrom: number | null = null;
  /** The window rule of the edition on the page (src/digest/windowRule.ts), for the report's facts. */
  private windowRule: number | null = null;
  /** The posts of the edition as the page holds them (the list's and the retained ones), how many only this device's file holds, and what the last walk to the window's start found. */
  private merged: ReadingPost[] = [];
  private retainedOnly = 0;
  /** When the page last read its list (for what counts as a new post). */
  private lastReadAt: number | null = null;
  private coverage: Coverage | null = null;
  /** True once a Refresh of this view has told the coverage itself (the file's is only read before that). */
  private coverageFresh: true | null = null;
  private readonly readOf = new WeakMap<DailyModel, number>();
  /** A change of another device arrived while a read, Refresh or write was running: one redraw follows when the page is free (see `drain`). Dropped on close. */
  private pending = false;
  private listSavedAt: number | null = null;
  private lastTick = 0;
  /** True once a Refresh (or a read of the saved list by it) has answered on this page: an empty edition then says "Nothing new", before that it asks for a Refresh. */
  private refreshed = false;
  /** The AI digest (layer on) of today's edition: the last write's failure (shown instead of the plain list), whether the automatic write is allowed now, and the edition a write finished for with nothing more to write. */
  private failure: string | null = null;
  private autoOnNow = false;
  private settledFor: number | null = null;
  private awaitEl: HTMLElement | null = null;
  private unregisterCross: (() => void) | null = null;
  /** The note of an edition page with no posts, kept so a Refresh can change what it says in place. */
  private emptyEl: HTMLElement | null = null;
  /** How many thumbnails this page drew, loading or waiting for a tap (the report's I9 line). */
  private photoCounts: PhotoCounts = { loading: 0, waiting: 0 };

  constructor(leaf: WorkspaceLeaf, private readonly host: DigestHost) {
    super(leaf);
  }
  override getViewType(): string {
    return BLYG_DAILY_VIEW;
  }
  override getDisplayText(): string {
    return "Blyg Digest";
  }
  override getIcon(): string {
    return "newspaper";
  }
  override async onOpen(): Promise<void> {
    this.contentEl.addClass("blyg-daily");
    setReaderMode("digest"); // this leaf shows the digest now: the reader's mode is the Digest until the person switches back
    watchMarks({ change: () => this.readPainters.forEach((f) => f()), reverted: (m) => this.say(m) });
    this.unwatchSync = this.host.watchSync?.(() => ((this.changeSeen = this.tick()), void this.redrawSynced())) ?? null;
    if (this.host.shelf?.on()) {
      this.host.shelf.reset(); // a Daily opening reads the shelf once (SH1)
      void this.host.shelf.opening().then(() => (this.savedPainters.forEach((f) => f()), void this.paintSaved()));
    }
    // The owner's own item ids (one list request at most once a session, the reader's own): when they arrive, the page is drawn again with the replies to you marked (#423).
    void this.host.ownIds?.().then((ids) => { if (ids.size > 0) { this.mineIds = ids; void this.redrawSynced(); } }, () => undefined);
    this.unregisterCross = registerOpen("digest", () => void this.refreshNow(false));
    await this.refresh();
  }
  override async onClose(): Promise<void> {
    this.runs++;
    this.unregisterCross?.();
    this.unregisterCross = null;
    this.unwatchSync?.();
    this.unwatchSync = null;
    this.pending = false;
    watchMarks(null);
    return Promise.resolve();
  }

  /** The queue that marks posts read (one for the plugin session), or null when the host cannot mark. */
  private queue(): MarkQueue | null {
    const host = this.host;
    return host.markRead ? sharedMarks((p) => host.markRead?.(p) ?? Promise.resolve({ ok: false }), realSleep, Date.now, host.markUnread ? (p) => host.markUnread?.(p) ?? Promise.resolve({ ok: false }) : undefined) : null;
  }
  private say(text: string): void {
    this.note = text;
    this.paintStatus();
  }
  /** The refresh's state, in place (no redraw). `busy`: the spinner shows. */
  private setLine(text: string | null, busy = false): void {
    this.line = text === null ? null : { text, busy };
    this.paintStatus();
  }
  private paintStatus(): void {
    const el = this.markStatus;
    if (!el) return;
    el.empty();
    const text = this.line ? this.line.text : [this.idle, this.note].filter(Boolean).join(" · ");
    if (this.saving > 0) drawSaving(el);
    else if (text) el.createSpan({ text });
    el.toggleClass("is-busy", this.line?.busy === true);
    if (this.line?.busy) el.setAttr("aria-busy", "true");
    else el.removeAttribute("aria-busy");
  }

  /** Keep where the page is scrolled to, under its edition (it is made again when the person comes Back from a post). */
  private saveScroll(): void {
    if (this.drawnKey !== null) rememberScroll(this.drawnKey, this.contentEl.scrollTop ?? 0);
  }

  /** Open a post in the reader: the position is kept first, so Back returns to the same place. Next and Previous there walk the whole page's order, whichever post this is. */
  private openEntry(p: ReadingPost, unreadOnly = false): void {
    this.saveScroll();
    void (unreadOnly ? this.host.openPost(p, this.leaf, this.order, { unreadOnly: true }) : this.host.openPost(p, this.leaf, this.order));
  }
  /** `p` is on the page now: it joins the order Next and Previous walk (once, at its first place). */
  private seen(p: ReadingPost | null | undefined): void {
    if (p) this.order.push(p);
  }

  /** Opening the page (and the fallback Refresh): read the saved list and draw it; the automatic write follows when it is due. */
  private async refresh(): Promise<void> {
    const root = this.contentEl;
    const run = ++this.runs;
    this.saveScroll();
    root.empty();
    root.createDiv({ cls: "blyg-daily-status", text: "Reading your list…" });
    this.line = null;
    this.setWorking(true);
    let model: DailyModel | null = null;
    let autoNote = "";
    try {
      const list = await this.host.loadList();
      if (run !== this.runs) return;
      if (list) ({ model, autoNote } = await this.makeModel(list, list.savedAt));
    } catch {
      model = null;
    } finally {
      if (run === this.runs) this.setWorking(false);
    }
    if (run !== this.runs) return;
    await this.finishOpen(model, autoNote);
    this.drain();
    if (model && takeCross("digest")) return void (await this.refreshNow(false)); // a tap on the Feed's Refresh: this page is refreshed too, once
    await this.readForInputs(model);
    await this.readForNewEdition(model);
  }

  /** #426: the first open of a new edition with the automatic write on updates the page once (see `newEditionReadDue`); the Refresh's own path, so the texts are written by the automatic-write rules. */
  private async readForNewEdition(model: DailyModel | null): Promise<void> {
    if (!model || !this.host.refresh || this.checking || !this.contentEl.isConnected) return;
    const autoOn = await (this.host.ai?.autoOn?.() ?? Promise.resolve(false)).catch(() => false);
    const facts = { autoOn, current: this.viewing === null, edition: model.edition ?? null, savedAt: this.listSavedAt, online: typeof navigator === "undefined" || navigator.onLine !== false, settled: this.working || this.busy || this.refreshed, doneFor: newEditionDone };
    if (!newEditionReadDue(facts)) return;
    newEditionDone = facts.edition;
    await this.refreshNow(false);
  }

  /**
   * The edition this device opened names posts it does not hold (another device saw them after this device's list was saved): one automatic read, the Refresh's own, so they arrive without a tap.
   * Never an AI request (`refreshNow(true)` skips the write), at most one per INPUT_READ_GAP_MS, and the page stays as it is when the read cannot supply them.
   */
  private async readForInputs(model: DailyModel | null): Promise<void> {
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    const now = Date.now();
    if (!model || this.viewing !== null || this.checking || !this.host.refresh || !this.contentEl.isConnected) return;
    if (!inputReadDue({ missing: this.missingInputs, online, settled: this.working || this.busy || this.refreshed, last: lastInputRead, now })) return;
    lastInputRead = now;
    await this.refreshNow(true);
  }

  /** The Refresh icon, the same action as the feed's and the digest's ONE update action: the Studio is asked to fetch, the list is read once, the new posts join the edition on the page, and the texts still missing are written only by the rules of the automatic write. The result is told in the meta line under the date. Drawn once, in place. */
  async refreshNow(auto = false, tap = false): Promise<void> {
    if (this.working) return;
    const run = ++this.runs;
    this.setWorking(true);
    this.setLine(FETCHING, true);
    this.paintEmpty(EMPTY_LOADING);
    try {
      if (!this.host.refresh) return void (await this.refreshSaved(run));
      const got = await this.host.refresh({ held: this.list, alive: () => run === this.runs && this.contentEl.isConnected, status: (t) => this.setLine(t.replace(/^Checking blygs/, "Fetching new posts"), true) });
      if (run !== this.runs || (!got.ok && got.cancelled)) return;
      if (!got.ok) return this.setLine(got.message || COULD_NOT_CHECK);
      this.refreshed = true;
      if (tap) crossTapped("digest"); // the Feed is refreshed too
      if (got.coverage) {
        this.coverage = got.coverage; // what this walk found: the page says when older posts could not be loaded
        this.coverageFresh = true;
      }
      const { model } = await this.makeModel(got.list, Date.now(), true);
      if (run !== this.runs) return;
      const n = this.added.size;
      await this.pageOf(model);
      const base = this.fetched(got.note, n);
      this.setLine(base);
      if (run === this.runs) this.render(model);
      if (run === this.runs && model && !auto) await this.writeMissing(model, base, n, run);
    } catch {
      if (run === this.runs) this.setLine(COULD_NOT_CHECK);
    } finally {
      if (run === this.runs) {
        this.setWorking(false);
        this.paintEmpty(this.refreshed ? EMPTY_NOTHING : EMPTY_PROMPT); // a Refresh that did not answer leaves the page as it was
        this.drain();
      }
    }
  }
  private tick(): number {
    this.lastTick = Math.max(Date.now(), this.lastTick + 1);
    return this.lastTick;
  }
  /** What this page holds and drew, for the report (src/digest/report.ts): counts and ids, the model's headlines, never a post's text. */
  private pageFacts(): PageFacts {
    const m = this.modelNow;
    const secOf = (i: number): string => this.sections?.find((s) => s.ids.includes(i))?.name ?? "";
    return {
      listPosts: this.list?.posts.length ?? null,
      refreshed: this.refreshed,
      since: m?.since ?? 0,
      until: m?.until ?? 0,
      postCount: m?.postCount ?? 0,
      added: this.added.size,
      stories: (m ? storiesOf(m) : []).map((c, i) => ({ id: c.id ?? "", held: c.posts.length, heldIds: c.posts.map((p) => p.remoteId), fresh: this.written[i]?.fresh?.length ?? 0, written: this.written[i] != null, headline: this.written[i]?.headline ?? "", section: secOf(i) })),
      singles: m?.mixed.length ?? 0,
      ...(this.host.menu?.storyRules ? { storyRules: { rules: this.host.menu.storyRules(), unearned: this.host.menu.storyRules() === "v2" ? (m ? storiesOf(m) : []).filter((c) => { const g = explicitGroups(c.posts); return g.length !== 1 || earned(g[0] ?? []) === null; }).length : 0 } } : {}),
      catchAllHeadings: this.toc.filter((t) => t.name === CATCH_ALL).length,
      ...(this.host.photos ? { photos: { mode: this.host.photos.mode(), ...this.photoCounts } } : {}),
      imageOnly: { singles: (m?.mixed ?? []).filter(isImageOnly).length, inStories: (m ? storiesOf(m) : []).reduce((k, c) => k + c.posts.filter(isImageOnly).length, 0) },
      letters: m?.letters.length ?? 0,
      corrections: m?.corrections.length ?? 0,
      retractions: m?.retractions.length ?? 0,
      sections: this.sections ? this.sections.map((s) => ({ name: s.name, stories: s.ids.length, singles: s.posts?.length ?? 0, withLine: Object.keys(s.lines ?? {}).length, groups: s.groups?.length ?? 0, groupIds: (s.groups ?? []).map((g) => g.id) })) : null,
      checking: this.checking,
      viewingEarlier: this.viewing !== null,
      aiOn: this.host.ai?.enabled() === true,
      list: this.list ? { ...listFactsOf(this.list.posts, this.listSavedAt), ids: this.merged.map((p) => p.remoteId) } : null,
      retainedOnly: this.retainedOnly,
      coverage: this.coverage === null ? "none" : this.coverage.complete ? "complete" : "incomplete",
      drawnLines: (this.sections ?? []).flatMap((s) => (s.posts ?? []).filter((id) => s.lines?.[id])),
      drawnWhere: drawnWhereOf(this.sections, m?.mixed ?? [], m ? storiesOf(m) : []),
      ...liveFacts(this.merged, m?.since ?? 0, m?.until ?? 0, this.windowRule === WINDOW_BY_CREATED),
      sync: { changeSeen: this.changeSeen, painted: this.painted, paintedFrom: this.paintedFrom },
      posts: postFactsOf(this.merged, m?.since ?? 0, m?.until ?? 0, this.windowRule === WINDOW_BY_CREATED),
    };
  }
  /** Change what the empty page says, in place (no redraw). */
  private paintEmpty(text: string): void {
    const el = this.emptyEl;
    if (!el || el.isConnected === false) return;
    el.empty();
    el.createSpan({ text });
  }
  /** #242: the menu offers "Refresh and re-sort this edition" only for today's edition (not a past one), with the AI layer on and the Story rules the Daily writes for. */
  private canRefreshEdition(model: DailyModel | null = this.modelNow): boolean {
    return model !== null && this.viewing === null && this.host.ai?.enabled() === true && this.host.menu?.storyRules?.() !== "v2";
  }
  /**
   * #242: refresh the current edition. The same edition (its id is its cutoff, nothing is started): the Refresh icon's own read (`auto`: no automatic write follows it), then a full re-sort through the
   * manual write, which is the only AI write here: it shows its estimate and waits for Send, it never takes the edition's one automatic attempt, and a failed or refused write leaves the page as it was.
   */
  async refreshEdition(): Promise<void> {
    if (this.working || this.busy || !this.canRefreshEdition()) return;
    await this.refreshNow(true);
    await this.writeFromCommand(true);
  }
  /** The command palette's "Write the digest" and "Re-sort digest sections" (the header has one update action, the refresh icon). The AI layer's consent and ceiling rules apply as before. */
  async writeFromCommand(resort: boolean): Promise<void> {
    const model = this.modelNow;
    if (!model || !this.host.ai?.enabled() || this.viewing !== null || this.host.menu?.storyRules?.() === "v2") return; // #364: v2 is a view; it never causes a write
    this.setLine(WRITING, true);
    await this.run(model, resort, false, "", () => this.setLine(null));
  }
  /** The line for a finished fetch: "3 new posts, grouped · as of 09:52" or "Nothing new · checked 09:52". */
  private fetched(note: string | undefined, n: number): string {
    const at = timeOnly(Date.now());
    return [note ?? "", n > 0 ? `${plural(n, "new post", "new posts")}, grouped · as of ${at}` : `Nothing new · checked ${at}`].filter(Boolean).join(" · ");
  }

  /**
   * After a fetch: the texts missing for new or changed stories are written, but only by the rules of the automatic write (AI layer on, setting on, consent recorded, the daily ceiling;
   * nothing is asked). With the AI layer off nothing is sent and the line stays "grouped"; with the layer on but automatic writing off, one line says the texts were not written.
   * The manual writes ("Write the digest", "Re-sort sections") are command-palette commands.
   */
  private async writeMissing(model: DailyModel, base: string, n: number, run: number): Promise<void> {
    const ai = this.host.ai;
    if (this.host.menu?.storyRules?.() === "v2") return; // #364: v2 is a view; it never causes a write
    if (!ai?.enabled() || this.busy || (this.written.slice(0, model.front.length).every((w) => w !== null) && n === 0)) return;
    if (!(await (ai.autoOn?.() ?? Promise.resolve(false)).catch(() => false))) {
      if (n > 0 && run === this.runs) this.setLine(`${plural(n, "new post", "new posts")} · ${AI_OFF}`);
      return;
    }
    if (run !== this.runs) return;
    this.setLine(WRITING, true);
    await this.run(model, false, true, "", (o) => {
      if (o?.status === "ok" && o.tokens) this.setLine(`${n > 0 ? `${plural(n, "new post", "new posts")} · texts written` : "Texts written"} · as of ${timeOnly(Date.now())}`);
      else this.setLine([base, this.note].filter(Boolean).join(" · "));
    });
  }

  /** A file of another device changed (DG16): read the edition, the history and the texts again and draw them in place. Nothing is asked of the Studio or the AI. */
  private async redrawSynced(): Promise<void> {
    if (!this.contentEl.isConnected) return;
    if (this.working || this.busy) return void (this.pending = true); // drawn once when the page is free
    if (!this.list) return;
    const run = ++this.runs;
    try {
      const savedAt = this.listSavedAt; // the list is the same; only the record is read again
      const { model } = await this.makeModel(this.list, Date.now());
      this.listSavedAt = savedAt;
      const h = await (this.host.history?.() ?? Promise.resolve(null)).catch(() => null);
      if (run !== this.runs) return;
      this.past = h?.editions ?? this.past;
      await this.pageOf(model);
      if (run === this.runs) this.render(model);
    } catch {
      /* the page stays as it was */
    }
  }

  /** The page is free (no read, Refresh or write running): draw the change that arrived meanwhile, once however many there were. A change that arrives during that read starts its own read, and the older one paints nothing. Local files only: no Studio request, no timer. */
  private drain(): void {
    if (!this.pending || this.working || this.busy || !this.contentEl.isConnected) return;
    this.pending = false;
    void this.redrawSynced();
  }

  /** Without a Studio conversation (a host that cannot ask): read the saved list again, in place. */
  private async refreshSaved(run: number): Promise<void> {
    const list = await this.host.loadList();
    if (run !== this.runs || !list) return this.setLine("There is no saved list to read yet.");
    this.refreshed = true;
    const { model } = await this.makeModel(list, list.savedAt, true);
    this.setLine(this.fetched(undefined, this.added.size));
    if (run === this.runs) this.render(model);
  }

  /**
   * The one projection of the page's saved text: the stories' texts and the sections are read from the edition's record and the cache, for the stories and posts the model holds.
   * Every path draws through it (open, return from Feed, Refresh, a sync redraw, right after a write), so what the record holds is shown the same way on all of them. No request.
   */
  private async pageOf(model: DailyModel | null): Promise<void> {
    const ai = this.host.ai;
    if (!model || !ai?.enabled()) {
      this.written = [];
      this.sections = null;
      return;
    }
    this.autoOnNow = await (ai.autoOn?.() ?? Promise.resolve(false)).catch(() => false);
    this.written = await ai.cached(storiesOf(model)).catch(() => []);
    this.sections = await (ai.cachedSections?.(storiesOf(model), model.mixed) ?? Promise.resolve(null)).catch(() => null);
  }

  /** The edition's model for this list. `mark`: what the page did not show before is marked new. */
  private async makeModel(list: { posts: ReadingPost[]; mentions: InboundMention[] }, savedAt: number, mark = false): Promise<{ model: DailyModel; autoNote: string }> {
    const readFrom = this.tick(); // a change seen after this is not in the model made below
    // The edition's posts: the list's and the ones only this device's file still holds. A retained post is shown as the list last said (its read mark from the mark queue when one is waiting).
    const kept = await this.host.retain?.(list.posts).catch(() => null);
    let posts = kept?.posts ?? list.posts;
    this.merged = posts;
    this.retainedOnly = kept?.retainedOnly ?? 0;
    this.queue()?.apply(posts, savedAt);
    this.listSavedAt = savedAt;
    this.list = { posts: list.posts, mentions: list.mentions };
    this.byId = new Map(posts.map((p) => [p.remoteId, p]));
    let win = await this.host.edition(posts);
    // Reader sync phase 4: posts the edition names and this device does not hold are fetched from the Studio by id (never a re-read of the whole list); one more look at the edition with them in hand.
    this.unresolved = [];
    if (this.viewing === null && !win.checking && win.missingRefs?.length && this.host.fetchMissing) {
      const got = await this.host.fetchMissing(win.missingRefs).catch(() => null);
      this.unresolved = got?.unresolved ?? [];
      if (got && got.posts.length > 0) {
        posts = [...posts, ...got.posts.filter((p) => !this.merged.some((m) => m.remoteId === p.remoteId))];
        this.merged = posts;
        this.byId = new Map(posts.map((p) => [p.remoteId, p]));
        win = await this.host.edition(posts);
      }
    }
    const seen = await this.host.versions?.(posts).catch(() => undefined);
    if (this.host.coverage && this.coverageFresh === null) this.coverage = await this.host.coverage().catch(() => null);
    const aiOn = this.host.ai?.enabled() === true;
    this.windowRule = win.win ?? null;
    const full = buildDaily(posts, list.mentions, win.since, win.until, win.grouped && !aiOn ? plainGrouped(win.grouped) : win.grouped, win.id, { ...(win.win === WINDOW_BY_CREATED ? { created: true } : {}), ...(aiOn ? { keepText: true } : {}), ...(this.host.menu?.storyRules?.() === "v2" ? { storyRules: "v2" as const } : {}), ...(seen ? { versions: seen } : {}) });
    this.fullModel = full;
    this.sourceList = sourcesOf(full);
    const filtered = applySourceFilter(full, hiddenSources(full.edition));
    const model = filtered.model;
    this.filteredOut = filtered.hiddenPosts;
    this.readOf.set(model, readFrom);
    this.readOf.set(full, readFrom);
    this.checking = win.checking === true;
    this.missingInputs = win.missing ?? 0;
    this.syncText = this.checking ? ["Checking for your other devices…"] : ((await this.host.syncLines?.(win.id ?? null).catch(() => [])) ?? []);
    const gap = this.checking ? null : coverageNote(this.coverage);
    if (gap !== null) this.syncText = [...this.syncText, gap];
    const lack = this.checking ? null : missingNote(this.unresolved);
    if (lack !== null) this.syncText = [...this.syncText, lack];
    const ids = new Set([...storiesOf(model).flatMap((c) => c.posts.map((p) => p.remoteId)), ...model.mixed.map((p) => p.remoteId)]);
    // "New" is a post the Studio first saw after the previous read of this view; a post that merely joined it (an older one a walk back to the window's start brought in) is not new.
    const after = this.lastReadAt ?? 0;
    this.added = mark && this.shown ? new Set([...ids].filter((id) => !this.shown?.has(id) && (Date.parse(this.byId.get(id)?.observedAt ?? "") || 0) > after)) : new Set();
    this.lastReadAt = readFrom;
    this.shown = ids;
    return { model, autoNote: win.auto?.note ?? "" };
  }

  private async finishOpen(model: DailyModel | null, autoNote: string): Promise<void> {
    const h = await (this.host.history?.() ?? Promise.resolve(null)).catch(() => null);
    this.past = h?.editions ?? [];
    this.pastCapped = h?.capped === true;
    this.note = autoNote;
    const jump = takeJump(); // the reader's "In the digest" chip: this edition, at that section
    if (jump) {
      this.viewing = jump.edition === model?.edition ? null : jump.edition;
      this.wantSection = jump.section;
      forgetScroll(scrollKey(jump.edition));
    }
    await this.pageOf(model);
    this.render(model);
    // The automatic write: the plain digest is on the page already; the text replaces it when it is ready.
    const ai = this.host.ai;
    if (model && ai?.enabled() && !this.busy && !this.checking && this.viewing === null && this.host.menu?.storyRules?.() !== "v2" && (await (ai.autoDue?.(model.front) ?? Promise.resolve(false)).catch(() => false))) void this.run(model, false, true);
  }

  /** The Refresh icon: busy while a read or a Refresh runs; in place, so the page does not redraw. */
  private setWorking(on: boolean): void {
    this.working = on;
    this.refreshBtns = this.refreshBtns.filter((b) => b.isConnected !== false);
    this.refreshBtns.forEach((b) => this.paintRefresh(b));
    this.paintAwaiting();
  }
  private paintRefresh(btn: HTMLElement): void {
    btn.toggleClass("is-busy", this.working);
    if (this.working) {
      btn.setAttr("disabled", "true");
      btn.setAttr("aria-busy", "true");
    } else {
      btn.removeAttribute("disabled");
      btn.removeAttribute("aria-busy");
    }
  }

  /** The manual write (a command), the automatic write, or the write after a Refresh: in the background; the page redraws when the answer is in. `lead`: what the status says first. */
  private run(model: DailyModel, resort: boolean, auto = false, lead = "", after?: (o: Outcome | null) => void): Promise<void> {
    const ai = this.host.ai;
    if (!ai || this.busy) return Promise.resolve();
    this.busy = true;
    this.failure = null;
    this.paintAwaiting();
    this.note = lead;
    const before = this.written;
    let outcome: Outcome | null = null;
    return ai
      .write(model.front, model.mixed, { resort, ...(auto ? { auto: true } : {}) })
      .then((o) => {
        outcome = o;
        this.note = o.note ?? nothingToWriteNote(o, before, model.front.length, model.mixed.length);
        if (o.status === "failed") {
          this.failure = o.note ?? "no reason given";
          this.note = auto ? `The automatic write did not work: ${this.failure}` : o.note ?? "The digest could not be written.";
        } else if (o.status === "ok" || o.status === "nothing-to-send") this.settledFor = model.edition ?? model.until;
        if (lead && this.note !== lead) this.note = [lead, this.note].filter(Boolean).join(" · ");
      })
      .catch(() => void ((this.failure = "The write did not finish."), (this.note = "The digest could not be written.")))
      .then(async () => {
        this.busy = false;
        after?.(outcome);
        await this.pageOf(model); // after a write the page is drawn from the record again, as on every other path
        this.render(model);
        this.drain();
      });
  }

  private render(model: DailyModel | null): void {
    this.painted = this.tick();
    this.paintedFrom = (model ? this.readOf.get(model) : undefined) ?? this.painted;
    this.edition = model?.edition ?? null;
    this.paint(model);
    this.drawnKey = scrollKey(this.viewing ?? model?.edition);
    const root = this.contentEl;
    const want = this.wantSection !== null ? this.sectionEls.get(sectionLabel(this.wantSection)) : undefined;
    this.wantSection = null;
    const put = (): void => (want ? want.scrollIntoView?.({ block: "start" }) : void (root.scrollTop = recalledScroll(this.drawnKey ?? "") ?? 0));
    put();
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(put); // once more after layout
  }

  private paint(model: DailyModel | null): void {
    const root = this.contentEl;
    this.saveScroll();
    this.sectionEls = new Map();
    this.toc = [];
    this.readPainters = [];
    this.photoCounts = { loading: 0, waiting: 0 };
    this.savedPainters = [];
    this.order = [];
    this.refreshBtns = [];
    this.emptyEl = null;
    publishPlacement(undefined, null); // set again by a page with sections
    root.empty();
    for (const f of ["default", "serif", "sans", "mono"] as const) root.toggleClass(`is-font-${f}`, f === this.host.font());
    const today = model?.edition ?? null;
    const savedRec = this.viewing !== null ? this.past.find((e) => e.id === this.viewing) : undefined;
    const pastRec = savedRec ? projectPast(this.host.menu?.storyRules?.() ?? "v1", savedRec, this.byId) : undefined; // #364: the same record under the chosen Story rules; nothing is written
    const ids = [...(today !== null ? [today] : []), ...this.past.map((e) => e.id).filter((id) => id !== today)];
    const shownId = pastRec ? pastRec.id : (today ?? ids[0] ?? 0);
    // The editions under the date (a tap on the date): today's first, then the older ones; only when there is something else to choose.
    const entries: EditionEntry[] = ids.map((id) => ({ id, label: id === today ? "Today" : editionLabel(id), meta: id === today ? (model ? `as of ${timeOnly(model.until)}` : "") : plural(this.past.find((e) => e.id === id)?.stories.length ?? 0, "story", "stories"), current: id === shownId }));
    const editions = ids.length > 1 || pastRec ? { entries, pick: (id: number) => { this.viewing = id === today ? null : id; this.render(model); } } : undefined;
    const bar = drawBar(root, { date: mastheadDate(this.viewing ?? model?.edition ?? model?.since ?? Date.now()), kicker: kickerOf(pastRec !== undefined), state: this.bar, toggle: () => void this.host.showFeed(this.leaf), ...(editions ? { editions } : {}), refresh: { hint: REFRESH_HINT, click: () => void this.refreshNow(false, true), made: (b) => (this.refreshBtns.push(b), this.paintRefresh(b)) } });
    if (this.host.menu) drawDigestMenu(bar.panel, this.host.menu, { fold: () => ((this.bar.open = false), this.render(model)), repaint: () => this.render(model), page: () => this.pageFacts(), ...(this.viewing === null && this.sourceList.length > 1 ? { sources: () => this.openSources(model) } : {}), ...(this.canRefreshEdition(model) ? { refreshEdition: () => void this.refreshEdition() } : {}) });
    if (!pastRec && this.host.ai?.enabled() !== true) root.createDiv({ cls: "blyg-daily-aioff", text: AI_OFF_INDICATOR, attr: { role: "status" } }); // AI off: the plain digest, always, and it says so
    if (pastRec) {
      const back = root.createEl("button", { cls: "blyg-daily-back", text: "‹ Back to today", attr: { "aria-label": "Back to today's edition" } });
      back.addEventListener("click", () => ((this.viewing = null), this.render(model)));
    }
    if (this.syncText.length > 0) for (const t of this.syncText) root.createDiv({ cls: "blyg-daily-meta blyg-daily-sync", text: t });
    this.drawHiddenBanner(root, model, pastRec !== undefined);
    if (pastRec) {
      this.markStatus = null;
      if (this.pastCapped) root.createDiv({ cls: "blyg-daily-meta", text: CAPPED_NOTE });
      drawPast(root, pastRec, this.byId, { open: (p) => this.openEntry(p), seen: (p) => this.seen(p), section: (name, el) => this.sectionEls.set(name, el), go: (name) => this.goTo(name) });
      return;
    }
    // The meta line under the date: the edition's count, and the Refresh's state in the same place (one element).
    this.markStatus = root.createDiv({ cls: "blyg-daily-meta blyg-daily-markstatus" });
    this.modelNow = model;
    this.idle = model ? `${plural(model.postCount, "post", "posts")} in this edition, as of ${timeOnly(model.until)}` : "";
    this.paintStatus();
    if (!model) {
      root.createDiv({ cls: "blyg-daily-empty", text: "There is no saved list to read yet. Open the reader and let it load, then come back." });
      return;
    }
    this.draw(root, model);
    this.savedSlot = root.createDiv({ cls: "blyg-daily-saved" }); // #477: the Saved list, last on today's page
    void this.paintSaved();
  }

  /** #195: the Sources sheet. The choice is for this edition and this page only; the model is filtered again from the unfiltered one, so nothing is fetched and the AI is not asked. */
  private openSources(model: DailyModel | null): void {
    const full = this.fullModel;
    if (!full) return;
    void import("./DigestModals").then(({ DigestSourcesModal }) => new DigestSourcesModal(this.app, this.sourceList, hiddenSources(full.edition), (hidden) => void this.setHidden(model, hidden)).open()); // loaded when asked: the sheet is rarely opened
  }

  private async setHidden(model: DailyModel | null, hidden: ReadonlySet<string>): Promise<void> {
    const full = this.fullModel;
    if (!full) return;
    setHiddenSources(full.edition, hidden);
    const f = applySourceFilter(full, hiddenSources(full.edition));
    this.readOf.set(f.model, this.readOf.get(model ?? full) ?? this.tick());
    this.filteredOut = f.hiddenPosts;
    await this.pageOf(f.model);
    this.render(f.model);
  }

  /** "2 sources hidden · Show all", under the masthead, whenever a filter is on (#195). */
  private drawHiddenBanner(root: HTMLElement, model: DailyModel | null, past: boolean): void {
    const full = this.fullModel;
    if (!full || past || !model) return;
    const hidden = hiddenSources(full.edition);
    const n = this.sourceList.filter((s) => hidden.has(s.key)).length;
    if (n === 0) return;
    const bar = root.createDiv({ cls: "blyg-daily-meta blyg-daily-hidden" });
    bar.createSpan({ text: `${plural(n, "source", "sources")} hidden${this.filteredOut > 0 ? `, ${plural(this.filteredOut, "post", "posts")} off this page` : ""} · ` });
    const all = bar.createEl("button", { cls: "blyg-daily-link", text: "Show all" });
    all.addEventListener("click", () => void this.setHidden(model, new Set()));
  }

  private draw(root: HTMLElement, m: DailyModel): void {
    if (m.postCount === 0 && m.letters.length === 0 && m.corrections.length === 0 && m.retractions.length === 0) {
      this.emptyEl = root.createDiv({ cls: "blyg-daily-empty" });
      this.emptyEl.createSpan({ text: this.refreshed ? EMPTY_NOTHING : EMPTY_PROMPT });
      return;
    }
    const sections = this.usableSections(m);
    if (this.awaiting(m, sections)) return this.drawAwaiting(root, m);
    this.drawLetters(root, m);
    const tocSlot = root.createDiv(); // the contents go here once the page below is drawn (a line per heading drawn, in the order drawn)
    if (sections) this.drawSectioned(root, m, sections);
    else this.drawPlain(root, m);
    if (sections || this.toc.length > 1) {
      // The plain page with one heading needs no contents. Counts and the Continue line follow the read marks (#396): drawn again whenever a mark changes.
      const cont = { next: () => this.order.find(isUnread) ?? this.toc.flatMap((e) => e.posts ?? []).find(isUnread) ?? null, open: (p: ReadingPost) => this.openEntry(p, true) }; // #479: count and button agree even while the page order is rebuilt
      const paintToc = (): void => (tocSlot.empty(), drawToc(tocSlot, this.toc, (name) => this.goTo(name), cont));
      paintToc();
      this.readPainters.push(paintToc);
    }
  }

  /**
   * AI on: today's edition is never shown as the plain list. Until the AI text (a story's text or the sections) is there, the page says what it waits for (src/digest/awaiting.ts) and, where a person can
   * move it on, offers the write. It ends when the edition has AI text, when a write finished with nothing more to write, or when the AI is switched off (then the plain digest, marked as such).
   */
  private awaiting(m: DailyModel, sections: Section[] | null): boolean {
    if (this.viewing !== null || this.host.ai?.enabled() !== true || this.host.menu?.storyRules?.() === "v2") return false;
    if (m.postCount === 0 || this.settledFor === (m.edition ?? m.until)) return false;
    return sections === null && this.written.every((w) => w === null);
  }
  private awaitState(): AwaitState {
    return awaitingState({ fetching: this.working, writing: this.busy, checking: this.checking, failure: this.failure, online: typeof navigator === "undefined" || navigator.onLine !== false, autoOn: this.autoOnNow });
  }
  private drawAwaiting(root: HTMLElement, _m: DailyModel): void {
    this.awaitEl = root.createDiv({ cls: "blyg-daily-awaiting" });
    this.paintAwaiting();
  }
  /** Draws the waiting panel in place (the state changes while a fetch or a write runs); no redraw of the page. */
  private paintAwaiting(): void {
    const el = this.awaitEl;
    if (!el || el.isConnected === false) return void (this.awaitEl = null);
    const st = this.awaitState();
    el.empty();
    el.toggleClass("is-busy", st.busy);
    if (st.busy) el.setAttr("aria-busy", "true");
    else el.removeAttribute("aria-busy");
    el.createDiv({ cls: "blyg-daily-awaiting-title", text: st.title });
    el.createDiv({ cls: "blyg-daily-awaiting-text", text: st.text });
    if (st.action) {
      const b = el.createEl("button", { cls: "blyg-daily-awaiting-action", text: st.action });
      b.addEventListener("click", () => void this.writeFromCommand(false));
    }
  }

  /** #477: the posts saved for later (the shelf shared with the Feed), as one section at the end of today's page. A personal reading list: it is no part of the edition, so it touches neither the order Next walks nor the unread counts. Nothing saved: no section. */
  private async paintSaved(): Promise<void> {
    const slot = this.savedSlot;
    const shelf = this.host.shelf;
    if (!slot || !shelf?.on() || !shelf.ready()) return;
    let timer = 0;
    const posts = await Promise.race([shelf.saved().catch(() => null), new Promise<null>((r) => (timer = window.setTimeout(() => r(null), 15_000)))]); // a slow Studio leaves the section out; it never holds the page
    window.clearTimeout(timer);
    if (posts === null || slot.isConnected === false) return;
    slot.empty();
    this.toc = this.toc.filter((e) => e.name !== SAVED_TITLE);
    this.sectionEls.delete(SAVED_TITLE);
    if (posts.length > 0) {
      const keep = this.order.length;
      const s = this.section(slot, SAVED_TITLE, posts.length);
      for (const p of posts) this.drawSingle(s, p);
      this.order.length = keep;
    }
    this.readPainters.forEach((f) => f());
  }

  private drawPlain(root: HTMLElement, m: DailyModel): void {
    const shown = storiesOf(m);
    if (shown.length > 0 || m.mixed.length > 0) {
      const s = this.section(root, TOP_STORIES, postsIn(shown), undefined, shown.flatMap((c) => c.posts));
      s.addClass("blyg-sections-lead"); // the plain page's front block is the lead, too
      if (shown.length === 0) s.createDiv({ cls: "blyg-daily-empty", text: "No stories with several posts yet." });
      shown.forEach((c, i) => this.drawCluster(s, c, this.written[i] ?? null));
      const made = this.written.filter((w): w is Written => w !== null);
      if (made.length > 0) s.createDiv({ cls: "blyg-daily-meta blyg-story-credit", text: `Written by ${made[0]?.model ?? ""} from ${plural(made.reduce((k, w) => k + w.posts, 0), "post", "posts")}` });
      this.drawRest(s, m);
    }
    this.drawChanges(root, m);
    this.drawMixed(root, m);
  }

  /** Letters (#330): directly below the masthead, above Contents; a compact, quietly shaded block; the entries are the same as ever. */
  private drawLetters(root: HTMLElement, m: DailyModel): void {
    if (m.letters.length > 0) {
      const s = this.section(root, "Letters", m.letters.length);
      s.addClass("blyg-letters");
      for (const l of m.letters) {
        this.seen(l.post);
        const row = s.createDiv({ cls: "blyg-daily-row" });
        const open = row.createEl("button", { cls: "blyg-daily-link", text: `${l.who} ${l.words} your item${l.headline ? `: ${l.headline}` : ""}` });
        open.addEventListener("click", () => {
          if (l.post) this.openEntry(l.post);
          else if (l.mention.sourcePage) this.host.openWeb(l.mention.sourcePage);
        });
        row.createDiv({ cls: "blyg-daily-meta", text: stamp(l.when) });
      }
    }
  }

  private drawChanges(root: HTMLElement, m: DailyModel): void {
    if (m.corrections.length > 0) {
      const s = this.section(root, "Corrections", m.corrections.length);
      const lazy: Array<{ c: Correction; row: HTMLElement; head: HTMLElement }> = [];
      for (const c of m.corrections) {
        this.seen(c.post);
        const row = s.createDiv({ cls: "blyg-daily-row" });
        // Order: the post's excerpt (or the AI's line), then the author's change note in bold at the same size, then the author and revision. No note: no second line.
        const head = row.createEl("button", { cls: c.note ? "blyg-daily-link blyg-correction-headline" : "blyg-daily-link", text: c.headline });
        head.addEventListener("click", () => this.openEntry(c.post));
        if (c.note) row.createEl("button", { cls: "blyg-daily-link blyg-correction-note", text: c.note }).addEventListener("click", () => this.openEntry(c.post));
        row.createDiv({ cls: "blyg-daily-meta", text: `${c.post.authorName ?? c.post.subscriptionTitle} · ${c.revised}` });
        if (!c.note) lazy.push({ c, row, head });
      }
      if (this.host.changeNote && lazy.length > 0) void this.fillChangeNotes(lazy.slice(0, NOTES_PER_DRAW));
    }
    if (m.retractions.length > 0) {
      const s = this.section(root, "Retractions", m.retractions.length);
      for (const r of m.retractions) {
        this.seen(r.post);
        const row = s.createDiv({ cls: "blyg-daily-row" });
        row.createEl("button", { cls: "blyg-daily-link", text: r.headline }).addEventListener("click", () => this.openEntry(r.post));
        row.createDiv({ cls: "blyg-daily-meta", text: `${r.post.authorName ?? r.post.subscriptionTitle} · withdrawn` });
      }
    }
  }

  /** Fill in the change notes of revised posts, one after the other (the Studio is metered); a row that has none, or whose page was drawn again, stays as it was. The text goes in as text only. */
  private async fillChangeNotes(rows: ReadonlyArray<{ c: Correction; row: HTMLElement; head: HTMLElement }>): Promise<void> {
    for (const { c, row, head } of rows) {
      const note = await (this.host.changeNote?.(c.post) ?? Promise.resolve("")).catch(() => "");
      if (!note || row.isConnected === false) continue;
      const lead = row.createEl("button", { cls: "blyg-daily-link blyg-correction-note", text: note });
      lead.addEventListener("click", () => this.openEntry(c.post));
      head.after(lead); // the note follows the excerpt and comes before the author line
      head.addClass("blyg-correction-headline");
    }
  }

  /** A single post: its content line in bold (the AI line's topic, else its first sentence), "by <Author>" in italics under it, and a small "Mark read". A tap on the row opens it in the reader; Back returns here. */
  /** A thumbnail of the first picture of `posts` (a story: its posts in order, the badge counts all their pictures). false when the Daily has none to draw or the setting source is absent. */
  private photo(into: () => HTMLElement, posts: readonly ReadingPost[], size: PhotoSize): boolean {
    const src = this.host.photos;
    if (!src) return false;
    const origin = src.origin();
    const photos = posts.flatMap((q) => photosOf(q, origin));
    return photos.length > 0 && drawPhoto(into(), photos, size, src.mode(), this.photoCounts) !== null; // `into` makes the row only when there is a picture to put in it
  }

  /** How many pictures a post carries (the indicator of a single post or a group's post; no picture is drawn). */
  private imageCount(p: ReadingPost): number {
    return photosOf(p, this.host.photos?.origin() ?? null).length;
  }

  private drawSingle(into: HTMLElement, p: ReadingPost, line?: string): void {
    this.seen(p);
    const row = into.createDiv({ cls: `blyg-daily-row blyg-story-mixed${this.added.has(p.remoteId) ? " blyg-is-new" : ""}` });
    const main = row.createDiv({ cls: "blyg-story-main" });
    if (this.added.has(p.remoteId)) main.createSpan({ cls: "blyg-story-updated blyg-story-newtag", text: "new" });
    this.toYou(row, p, main);
    const text = contentLine(p, line);
    const lineBtn = main.createEl("button", { cls: "blyg-daily-link blyg-story-who blyg-story-line", text: text || byLine(p) });
    lineBtn.addEventListener("click", (e) => {
      e?.stopPropagation?.();
      this.openEntry(p);
    });
    const by = text ? main.createDiv({ cls: "blyg-story-by", text: byLine(p) }) : null;
    keepSavedMark(by ?? lineBtn, p, this.host.shelf, this.savedPainters); // the saved mark, before the line that names the author
    row.addEventListener("click", () => this.openEntry(p));
    this.quick(row, p);
    drawImageMark(by ?? main, this.imageCount(p)); // no thumbnail: the Daily stays text-heavy, a small mark says the post has a picture
    const slot = row.createDiv({ cls: "blyg-story-markslot" });
    this.paintRead(row, slot, [p]);
  }

  /**
   * A same-author group of single posts, drawn like a small story (layout C): the model's one line as a bold heading a little smaller than a story's (the author's name when it gave
   * none), a meta line "N posts by <Author> · K unread" (without "by" when the heading is the author's name) with the story "+" marker, folded until tapped; unfolded, the members are the ordinary rows (each opens, marks and saves on its
   * own) and "Mark group read" ends the list, as with stories. The group has the read look of a story, the long-press menu of one, and its fold state is remembered the same way.
   * It says nothing about replies: an editorial grouping only.
   */
  private drawGroup(into: HTMLElement, g: Drawn["groups"][number], lines: Readonly<Record<string, string>>): void {
    const card = into.createDiv({ cls: "blyg-daily-cluster blyg-story blyg-story-group" });
    const author = authorOf(g.posts[0] as ReadingPost);
    const heading = groupHeading(g, lines); // the model's line, else the members' topics or keywords, else the author's name
    const title = card.createEl("button", { cls: `blyg-daily-link blyg-daily-headline blyg-story-headline blyg-group-headline blyg-story-font-${this.host.font()}`, text: heading });
    const meta = card.createDiv({ cls: "blyg-daily-meta" });
    const metaText = meta.createSpan({ text: "" });
    const fresh = g.posts.filter((p) => this.added.has(p.remoteId)).length;
    const paintMeta = (): void => {
      const unread = g.posts.filter(isUnread).length;
      metaText.textContent = [heading !== author ? `${plural(g.posts.length, "post", "posts")} by ${author}` : plural(g.posts.length, "post", "posts"), unread > 0 ? `${unread} unread` : "read", fresh > 0 ? `+${fresh} new` : ""].filter(Boolean).join(" \u00b7 ");
    };
    paintMeta();
    this.readPainters.push(paintMeta);
    drawStatusMark(card, g.posts, "group", this.readPainters);
    storyReadLook(card, g.posts, this.readPainters);
    for (const p of g.posts) this.seen(p); // folded or not, the group's posts are on the page
    const list = card.createDiv({ cls: "blyg-daily-members" });
    const key = scrollKey(this.viewing ?? this.edition);
    const id = `group:${g.id}`;
    const sq = this.queue();
    quickStory(card, g.posts, { open: () => g.posts[0] && this.openEntry(g.posts[0]), noun: "group", ...(sq ? { mark: (read: boolean) => void (read ? sq.enqueue(g.posts) : sq.enqueueUnread(g.posts)) } : {}) });
    let open = storyUnfolded(key, id);
    const paintOpen = addStoryMark(card, meta, [title], () => toggle((open = !open)), "group");
    const toggle = (now: boolean): void => {
      list.empty();
      paintOpen(now);
      setStoryUnfolded(key, id, now);
      if (!now) return;
      for (const p of g.posts) this.drawMember(list, p, this.added.has(p.remoteId), lines[p.remoteId]);
      drawStoryMark(list, g.posts, sq, this.host.markUnread !== undefined, this.readPainters, "group");
    };
    toggle(open);
    title.addEventListener("click", () => toggle((open = !open)));
  }

  /**
   * One post inside an unfolded story or group, drawn the same way in both (#362): the author's name as its headline, the post's own words under it (a group's saved line for the post when it
   * has one, else the post's first lines: the text is the one already saved, nothing is asked for), the saved mark, the read mark at the right. A tap anywhere on the row opens the post.
   */
  private drawMember(list: HTMLElement, p: ReadingPost, isNew: boolean, line?: string): void {
    const row = list.createDiv({ cls: `blyg-daily-row blyg-daily-member${isNew ? " blyg-is-new" : ""}` });
    const main = row.createDiv({ cls: "blyg-story-main" });
    const who = main.createEl("button", { cls: "blyg-daily-link blyg-daily-who", text: `${p.authorName ?? p.subscriptionTitle}${p.isReply ? " (reply)" : ""}` });
    who.addEventListener("click", (e) => {
      e?.stopPropagation?.();
      this.openEntry(p);
    });
    const saved = line ? topicOf(line, p) : "";
    const preview = saved !== "" ? saved : previewOf(p) || (isImageOnly(p) ? IMAGE_POST : ""); // a post of pictures only is called what it is
    this.toYou(row, p, main);
    const previewEl = preview ? main.createDiv({ cls: "blyg-daily-preview", text: preview }) : null;
    this.earlier(main, p);
    keepSavedMark(who, p, this.host.shelf, this.savedPainters);
    row.addEventListener("click", () => this.openEntry(p));
    this.quick(row, p);
    drawImageMark(previewEl ?? main, this.imageCount(p)); // no thumbnail in a group's list either: a small mark
    this.paintRead(row, row.createDiv({ cls: "blyg-story-markslot" }), [p]);
  }

  /** #245: a reply to a post from before this edition shows that parent as quiet "Earlier" context. It opens the parent but is not part of the page: not counted, not in the order Next walks. */
  private earlier(main: HTMLElement, p: ReadingPost): void {
    const m = this.modelNow;
    const parent = m && this.viewing === null ? earlierParent(p, this.merged, m.since, this.windowRule === WINDOW_BY_CREATED) : null;
    if (parent === null) return;
    const line = main.createEl("button", { cls: "blyg-daily-earlier blyg-reader-quiet", text: `In reply to ${parent.authorName ?? parent.subscriptionTitle}: ${previewOf(parent, 90) || "(no text)"}`, attr: { title: "Open the post this answers (it is from before this edition)" } });
    line.addEventListener("click", (e) => (e?.stopPropagation?.(), this.openEntry(parent)));
  }

  /** A post that answers one of the owner's own items looks as it does in the Feed: a green edge and the "reply to you" tag (#423). `tag`: where the tag goes (rows that have a body line). */
  private toYou(row: HTMLElement, p: ReadingPost, tag?: HTMLElement): void {
    if (!isReplyToMine(p, this.mineIds)) return;
    row.addClass("is-reply-to-you");
    tag?.createSpan({ cls: "blyg-reader-badge is-toyou blyg-daily-toyou", text: "reply to you", attr: { title: "This post answers one of your own items" } });
  }

  /** The quick menu (long press or right click) of a post's row; marks go through the same queue as the read symbol. */
  private quick(el: HTMLElement, p: ReadingPost): void {
    const q = this.queue();
    const host = this.host;
    const shelf = host.shelf;
    // The shelf is read once per opening of the Daily (the first menu that needs it); Save and Remove are one write each, said in the line under the masthead.
    const shelfMenu = shelf?.on() ? { shelf: { state: () => (shelf.ready() || shelf.lost?.() === true || shelf.settling?.() === true ? { saved: shelf.has(p), full: shelf.full() } : null), toggle: () => (this.saving++, this.paintStatus(), void shelf.toggle(p).catch((): ShelfResult => ({ ok: false, message: "Could not save, no connection. Tap Save to try again." })).finally(() => this.saving--).then((r) => (this.say(r.ok ? (r.saved ? "Saved for later." : "Removed from saved.") : r.message), this.savedPainters.forEach((f) => f()), void this.paintSaved()))) } } : {};
    quickPost(el, () => p, { open: () => this.openEntry(p), ...(host.replyTo ? { reply: () => void host.replyTo?.(p) } : {}), ...(q ? { mark: (read: boolean) => void (read ? q.enqueue([p]) : q.enqueueUnread([p])) } : {}), ...shelfMenu, ...this.hideEntry(p) }, this.contentEl);
  }

  /** #195: "Hide posts from <source> today" in a post's menu: today's page only, and only while there is more than one source to show. */
  private hideEntry(p: ReadingPost): { hideSource?: { name: string; hide(): void } } {
    const full = this.fullModel;
    const key = sourceKey(p);
    if (!full || this.viewing !== null || key === "" || this.sourceList.length < 2) return {};
    return { hideSource: { name: p.subscriptionTitle || p.origin || "this source", hide: () => void this.setHidden(this.modelNow, new Set([...hiddenSources(full.edition), key])) } };
  }

  /** The "read" look of a post's row and its read symbol (a circle to mark read, a check to mark unread again), now and after every change of a mark. `slot` holds the symbol. (A story's own mark is digestStory.ts.) */
  private paintRead(card: HTMLElement, slot: HTMLElement, posts: readonly ReadingPost[]): void {
    const paint = (): void => {
      const unread = markable(posts);
      card.toggleClass("blyg-is-read", posts.every((q) => !isUnread(q)));
      slot.empty();
      const q = this.queue();
      const back = q && this.host.markUnread ? unmarkable(posts) : [];
      if (!q || (unread.length === 0 && back.length === 0)) return drawPostStatus(slot, posts); // nothing to toggle: the same mark, as a status
      const read = unread.length === 0; // every post that can be marked is read: the symbol shows it, a tap puts it back
      const btn = slot.createEl("button", { cls: `blyg-mark clickable-icon${read ? " is-read" : ""}`, attr: { "aria-label": read ? "Mark unread" : "Mark read", title: read ? "Read: mark this post unread again" : "Mark this post read", "aria-pressed": String(read) } });
      drawGlyph(btn, posts);
      btn.addEventListener("click", (e) => {
        e?.stopPropagation?.();
        void (read ? q.enqueueUnread(posts) : q.enqueue(posts));
      });
    };
    paint();
    this.readPainters.push(paint);
  }

  /** The Mixed bag of the plain page (no sections): every single post. With sections, the catch-all section holds the posts no section holds (digest/catchAll.ts). */
  private drawMixed(root: HTMLElement, m: DailyModel): void {
    const posts = [...m.mixed].sort(byNewestPost);
    if (posts.length > 0) {
      const s = this.section(root, MIXED_BAG, posts.length, undefined, posts);
      for (const p of posts) this.drawSingle(s, p);
    }
  }

  /** The sections to draw, cleaned against what is on the page: a number out of range, a post that is not in the Mixed bag, or one that is in two sections is dropped; a story no section holds goes to Other. null: the plain front page. */
  private usableSections(m: DailyModel): Section[] | null {
    const sec = this.sections;
    if (!sec || sec.length === 0) return null;
    const seen = new Set<number>();
    const seenPosts = new Set<string>();
    const single = new Set(m.mixed.map((p) => p.remoteId));
    const out: Section[] = sec.map((x) => ({
      name: x.name,
      ...(x.about ? { about: x.about } : {}),
      ...(x.lines ? { lines: x.lines } : {}),
      ...(x.groups ? { groups: x.groups } : {}),
      ids: x.ids.filter((i) => Number.isInteger(i) && i >= 0 && i < storiesOf(m).length && !seen.has(i) && !!seen.add(i)),
      posts: (x.posts ?? []).filter((id) => single.has(id) && !seenPosts.has(id) && !!seenPosts.add(id)),
    }));
    const lost = storiesOf(m).map((_, i) => i).filter((i) => !seen.has(i));
    if (lost.length > 0) {
      const other = out.find((x) => x.name === OTHER_NAME);
      if (other) other.ids.push(...lost);
      else out.push({ name: OTHER_NAME, ids: lost, posts: [] });
    }
    return out.filter((x) => x.ids.length + (x.posts?.length ?? 0) > 0);
  }

  /** With sections: a short lead block (the biggest stories), then each section with its stories first and its single posts after, the one catch-all section (the Other sections and the posts no section holds), then the changes (Letters stand above the contents). */
  private drawSectioned(root: HTMLElement, m: DailyModel, recorded: Section[]): void {
    const shown = storiesOf(m);
    const lead = leadCount(m.front.length);
    const byId = new Map(m.mixed.map((p) => [p.remoteId, p]));
    // One catch-all heading (#328): the sections called Other and the like, and the posts no section holds, are drawn together (draw time only; the record keeps its names).
    const held = new Set(recorded.flatMap((x) => x.posts ?? []));
    const sections = mergeCatchAll(recorded, m.mixed.filter((q) => !held.has(q.remoteId)).map((q) => q.remoteId));
    const drawn: Drawn[] = drawnSections(sections, shown, byId, (i) => i < lead);
    const updates = this.takeUpdates(m, drawn, shown); // #404: replies to an older story come back as "Update" rows in that story's section
    // Where each post is drawn, for the reader's "In the digest" chip: the lead block is "Top stories" (its stories are not drawn again in their sections).
    const where = new Map<string, string>();
    for (let i = 0; i < lead; i++) for (const q of shown[i]?.posts ?? []) where.set(q.remoteId, TOP_STORIES);
    for (const d of drawn) {
      for (const i of d.stories) for (const q of shown[i]?.posts ?? []) where.set(q.remoteId, sectionLabel(d.name));
      for (const q of d.singles) where.set(q.remoteId, sectionLabel(d.name));
      for (const u of updates.get(d) ?? []) for (const q of u.replies) where.set(q.remoteId, sectionLabel(d.name));
    }
    publishPlacement(m.edition, where);
    // The lead block, then the sections; the page order is the rule in digest/order.ts. The contents (draw()) are made from the headings as they are drawn.
    const front = this.section(root, TOP_STORIES, postsIn(shown.slice(0, lead)), undefined, shown.slice(0, lead).flatMap((c) => c.posts));
    front.addClass("blyg-sections-lead");
    for (let i = 0; i < lead; i++) {
      const c = shown[i];
      if (c) this.drawCluster(front, c, this.written[i] ?? null);
    }
    for (const sec of drawn) {
      const back = (updates.get(sec) ?? []).flatMap((u) => u.replies);
      const box = this.section(root, sectionLabel(sec.name), sec.stories.reduce((k, i) => k + (shown[i]?.posts.length ?? 0), 0) + sec.singles.length + back.length, sec.about, [...sec.stories.flatMap((i) => shown[i]?.posts ?? []), ...back, ...sec.singles]);
      box.addClass("blyg-sections-section");
      for (const i of sec.stories) {
        const c = shown[i];
        if (c) this.drawCluster(box, c, this.written[i] ?? null);
      }
      for (const u of updates.get(sec) ?? []) this.drawUpdate(box, u);
      const lines = sections.find((x) => x.name === sec.name)?.lines ?? {};
      // Stories first (above), then the groups, then the single posts: the same order in every section (#363). Each tier keeps its own order (a group stands where its first member stood).
      const grouped = new Set<string>();
      for (const g of sec.groups) for (const p of g.posts) grouped.add(p.remoteId);
      const groupOf = new Map<string, Drawn["groups"][number]>();
      for (const g of sec.groups) for (const p of g.posts) groupOf.set(p.remoteId, g);
      const drawnGroups = new Set<Drawn["groups"][number]>();
      for (const p of sec.singles) {
        const g = groupOf.get(p.remoteId);
        if (g && !drawnGroups.has(g)) {
          drawnGroups.add(g);
          this.drawGroup(box, g, lines);
        }
      }
      for (const p of sec.singles) if (!grouped.has(p.remoteId)) this.drawSingle(box, p, lines[p.remoteId]);
    }
    const made = this.written.filter((w): w is Written => w !== null);
    const tail = root.createDiv({ cls: "blyg-daily-section" });
    if (made.length > 0) tail.createDiv({ cls: "blyg-daily-meta blyg-story-credit", text: `Written by ${made[0]?.model ?? ""} from ${plural(made.reduce((k, w) => k + w.posts, 0), "post", "posts")}.` });
    this.drawRest(tail, m);
    this.drawChanges(root, m);
  }

  /**
   * #404: find the single posts that reply to a story of an earlier edition and take them out of their sections' single posts, to be drawn as that story's "Update" row in the story's
   * original section (made again, last, when today's page has no section of that name). Replies inside a same-author group stay in it. Nothing when the reader holds no history.
   */
  private takeUpdates(m: DailyModel, drawn: Drawn[], shown: readonly Cluster[]): Map<Drawn, ReturningStory[]> {
    const out = new Map<Drawn, ReturningStory[]>();
    if (m.edition == null || this.past.length === 0) return out;
    const grouped = new Set(drawn.flatMap((d) => d.groups.flatMap((g) => g.posts.map((q) => q.remoteId))));
    const cands = drawn.flatMap((d) => d.singles).filter((q) => !grouped.has(q.remoteId));
    const inEdition = new Set([...shown.flatMap((c) => c.posts.map((q) => q.remoteId)), ...m.mixed.map((q) => q.remoteId)]);
    for (const r of returningStories(cands, this.past, m.edition, inEdition)) {
      const name = r.section;
      if (name === null) continue; // the plain front page: no section to stand in
      let into = drawn.find((d) => sectionLabel(d.name) === sectionLabel(name));
      if (!into) {
        into = { name, stories: [], singles: [], groups: [], newest: 0 };
        drawn.push(into);
      }
      const gone = new Set(r.replies.map((q) => q.remoteId));
      for (const d of drawn) d.singles = d.singles.filter((q) => !gone.has(q.remoteId));
      into.newest = Math.max(into.newest, ...r.replies.map((q) => postTime(q)));
      out.set(into, [...(out.get(into) ?? []), r]);
    }
    return out;
  }

  /** #404: the "Update" row: the saved headline of the older story, smaller than a new story's, a small "Update" tag and a line saying where it is from. Folded until tapped; unfolded: the saved summary line (the old description) and the new replies. No new text. */
  private drawUpdate(into: HTMLElement, r: ReturningStory): void {
    const card = into.createDiv({ cls: "blyg-daily-update" });
    for (const p of r.replies) this.seen(p); // folded or not, the replies are on the page in this order
    const head = card.createEl("button", { cls: "blyg-daily-link blyg-daily-update-headline", text: r.headline });
    head.createSpan({ cls: "blyg-story-updated blyg-story-newtag", text: "Update" });
    const unread = r.replies.filter((p) => this.added.has(p.remoteId)).length;
    card.createDiv({ cls: "blyg-daily-meta", text: [`Earlier story, ${editionLabel(r.edition)}`, plural(r.replies.length, "new reply", "new replies"), unread > 0 ? `${unread} new` : ""].filter(Boolean).join(" · ") });
    const list = card.createDiv({ cls: "blyg-daily-members" });
    const key = scrollKey(this.viewing ?? this.edition);
    const id = `update:${r.sid}`;
    let open = storyUnfolded(key, id);
    const paint = (): void => {
      list.empty();
      head.setAttr("aria-expanded", String(open));
      if (!open) return;
      if (r.summary) list.createDiv({ cls: "blyg-daily-meta blyg-daily-update-old", text: r.summary });
      for (const p of r.replies) this.drawMember(list, p, this.added.has(p.remoteId));
    };
    paint();
    const flip = (): void => ((open = !open), setStoryUnfolded(key, id, open), paint());
    head.addEventListener("click", flip);
    card.addEventListener("click", (e) => (e?.target === card ? flip() : undefined));
  }

  /** What is not on the front page, told as it is, with one collapsed list; then the grouping rules in plain words. */
  private drawRest(into: HTMLElement, m: DailyModel): void {
    const rest = summarizeRest(m.rest);
    if (rest.line) {
      const box = into.createDiv({ cls: "blyg-daily-rest" });
      box.createDiv({ cls: "blyg-daily-meta", text: rest.line });
      rest.posts.forEach((p) => this.seen(p));
      const open = box.createEl("button", { cls: "blyg-daily-btn", text: `Other posts (${rest.posts.length})` });
      const list = box.createDiv({ cls: "blyg-daily-others" });
      let shown = false;
      open.addEventListener("click", () => {
        shown = !shown;
        list.empty();
        open.setAttr("aria-expanded", String(shown));
        if (!shown) return;
        for (const p of rest.posts) {
          const row = list.createDiv({ cls: "blyg-daily-row blyg-daily-member" });
          this.toYou(row, p);
          row.createEl("button", { cls: "blyg-daily-link blyg-daily-who", text: p.authorName ?? p.subscriptionTitle }).addEventListener("click", () => this.openEntry(p));
          const preview = previewOf(p);
          if (preview) row.createDiv({ cls: "blyg-daily-preview", text: preview });
        }
      });
    }
    const how = into.createEl("details", { cls: "blyg-daily-how" });
    how.createEl("summary", { text: "How this is grouped" });
    for (const line of GROUPING_NOTE) how.createEl("p", { text: line, cls: "blyg-daily-meta" });
  }

  /** A heading box. `count`: the items drawn under it; every heading drawn is a line of the contents, in the order it is drawn (see tocSlot). */
  private section(root: HTMLElement, title: string, count: number, about?: string, posts?: readonly ReadingPost[]): HTMLElement {
    const s = root.createDiv({ cls: "blyg-daily-section" });
    s.createEl("h3", { text: title });
    if (about) s.createDiv({ cls: "blyg-section-about", text: about }); // the AI's one-line byline, muted; none when it gave none
    this.sectionEls.set(title, s);
    this.toc.push({ name: title, count, ...(posts ? { posts } : {}) });
    return s;
  }

  /** Scroll to a section's box (the table of contents, the reader's chip). */
  private goTo(name: string): void {
    (this.sectionEls.get(name) ?? this.sectionEls.get(sectionLabel(name)))?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }

  /** #195: posts of hidden sources that stay inside a story with other sources (the story's text was written from all of them). */
  private hiddenIn(c: Cluster): number {
    const h = this.fullModel ? hiddenSources(this.fullModel.edition) : null;
    return h && h.size > 0 ? c.posts.filter((p) => h.has(sourceKey(p))).length : 0;
  }

  private drawCluster(into: HTMLElement, c: Cluster, ai: Written | null): void {
    const card = into.createDiv({ cls: "blyg-daily-cluster blyg-story" });
    const blygs = new Set(c.posts.map((p) => p.subscriptionTitle || p.origin || "")).size;
    const title = card.createEl("button", { cls: `blyg-daily-link blyg-daily-headline blyg-story-headline blyg-story-font-${this.host.font()}`, text: ai ? ai.headline : c.headline });
    // The story's thumbnail sits in the summary's row (the "lede": a flex row of the summary and the thumbnail, tops level), under a headline that keeps the whole width. It is never a sibling of the headline, so it cannot sit beside it or its read mark.
    let lede = card;
    const hasPhoto = this.photo(() => (lede = card.createDiv({ cls: "blyg-story-lede" })), c.posts, "lead");
    if (hasPhoto) card.addClass("blyg-has-photo");
    // Generated text: put on the page as text only (never HTML). The "Written by" label is once, under the front page.
    const summary = ai?.summary ? lede.createEl("button", { cls: "blyg-daily-link blyg-story-summary", text: ai.summary }) : null;
    const names = c.posts.map(authorOf);
    const meta = card.createDiv({
      cls: "blyg-daily-meta",
      text: [`${plural(c.posts.length, "post", "posts")} in ${plural(blygs, "blyg", "blygs")}`, authorsLine(c.posts), ai ? "" : keywordsOf(c.terms, names).join(" · ")].filter(Boolean).join(" · ") + (this.hiddenIn(c) > 0 ? ` · +${this.hiddenIn(c)} hidden` : ""),
    });
    // A story with saved text measures "new" against the text (the record's `fresh`); one without it, against what this page's Refresh added. The row highlight keeps both.
    const added = c.posts.map((p) => p.remoteId).filter((id) => this.added.has(id));
    const fresh = new Set([...(ai?.fresh ?? []), ...added]);
    drawNewMarker(meta, c.posts, new Set(ai ? ai.fresh ?? [] : added), this.readPainters);
    // Recorded members this device does not hold: one muted line, apart from a withdrawn post (that one is a retraction).
    if (ai && (c.missing ?? 0) > 0) card.createDiv({ cls: "blyg-daily-meta blyg-story-missing", text: `${plural(c.missing ?? 0, "more post", "more posts")} not in your list` });
    drawStatusMark(card, c.posts, "story", this.readPainters);
    storyReadLook(card, c.posts, this.readPainters); // the story's read look follows its posts; "Mark story read" is the last item of its unfolded list
    const list = card.createDiv({ cls: "blyg-daily-members" });
    const story = c.id ?? c.headline;
    for (const p of c.posts) this.seen(p); // folded or not, a story's posts are on the page in this order
    const sq = this.queue();
    quickStory(card, c.posts, { open: () => c.posts[0] && this.openEntry(c.posts[0]), ...(sq ? { mark: (read: boolean) => void (read ? sq.enqueue(c.posts) : sq.enqueueUnread(c.posts)) } : {}) });
    const key = scrollKey(this.viewing ?? this.edition);
    const paintOpen = addStoryMark(card, meta, [title, ...(summary ? [summary] : [])], () => toggle((open = !open)));
    const toggle = (open: boolean): void => {
      list.empty();
      paintOpen(open);
      setStoryUnfolded(key, story, open);
      if (!open) return;
      for (const p of c.posts) this.drawMember(list, p, fresh.has(p.remoteId));
      drawStoryMark(list, c.posts, sq, this.host.markUnread !== undefined, this.readPainters);
    };
    let open = storyUnfolded(key, story);
    toggle(open);
    // The summary does what the headline does.
    title.addEventListener("click", () => toggle((open = !open)));
    summary?.addEventListener("click", () => toggle((open = !open)));
  }
}
