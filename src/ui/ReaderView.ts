// S15, the reader pane: a feed of the posts of the blygs the owner reads, a mentions list, one post at a time, and the hand-offs a reader needs (reply in
// Obsidian, open in the browser, mark read). Drawing only; what it asks of the plugin is `ReaderHost`. Foreign markup goes through defang.ts and
// `sanitizeHTMLToDom` only. A post is always shown as text; the blyg's name above it opens the post's page outside Obsidian.
//
// Layout: a header that never scrolls away (tabs and controls, or for a post two rows: the way out and its small print, then the read mark, Reply and Previous / Next; and a status line only when something happened) above a
// body that scrolls by itself. Read state changes at once, in place, and is put back if the Studio refuses.
import { drawChosenNames } from "./chosenNames";
import { styleButton, type ButtonOpts } from "./readerButton";
import { UNAUTHORIZED_NOTE } from "../studio/client"; import { drawMenuButton, drawMenuPanel, type FeedMenu } from "./readerMenu"; import { drawDismissed, type DismissedHost } from "./readerDismissed"; import { drawInResponseTo } from "./readerInResponse"; import { drawChangeNote } from "./readerChangeNote"; import type { ContactHost } from "../app/contactBook"; import { openAddContact } from "./ContactModal"; import { drawTldr } from "./readerTldr";
import { ItemView, sanitizeHTMLToDom, setIcon, type WorkspaceLeaf } from "obsidian";
import { isUnread, type InboundMention, type ReadingPost } from "../studio/reading";
import { quickPost } from "./quickMenu";
import { renderForeign, type ImageMode } from "./defang"; import { excerptOf, ownReplyExcerptOf, replyExcerptOf } from "./readerExcerpt";
export { excerptOf }; import { routeOwnLinks } from "./readerOwnLinks";
import { ownSourceText } from "./readerOwnPost"; import { Trail } from "./readerTrail"; import { drawFilterTail } from "./readerFilterTail"; import { shownMarker } from "./readerMarkShown"; import { openPostSearch } from "./readerSearchModal"; import type { PostSearchHost } from "../app/readerSearchLookup"; import type { PostHopperHost } from "../app/postHoppers"; import type { ReaderLinkHost } from "../app/readerLink"; import type { PostVersionsHost } from "../app/postVersions"; import type { RelatedNotesHost } from "../app/relatedNotes"; import { openRelatedNotes } from "./RelatedNotesModal"; import { openPostVersions } from "./PostVersionsModal"; import { openPostHoppers } from "./PostHopperModal"; import { activeFilters, arrange, isReplyToMine, OWN_SOURCE, readFilter, cardOf, DEFAULT_FILTER, frameable, LENGTH_LABELS, postOfQuote, readingTimeLabel, relativeTime, SORT_LABELS, sourcesOf, type FeedFilter, type FeedLength, type FeedSort } from "./readerFeed";
import { type ReaderFont } from "./readerFonts";
import { drawSendToNote, ReturnPoint, whenIdle } from "./readerExtras"; import { ReplyDock } from "./replyDock"; import { replyOffReason, replyTitleOf, syncReplyUi } from "./readerReplyUi";
import { AutoRead } from "./readerAutoRead"; import { drawOwnReception } from "./readerReception"; import { drawModeToggle, setReaderMode, switchMode } from "./readerMode";
import { askStudioToFetch, fetchOnce, isFetching } from "./readerFetch";
import { drawFeedStart, heldList, noteListLoaded, sessionSync, startReader, type Saved } from "./readerStart"; import { connectFor } from "./readerConnect";
import { askAndWait } from "../app/readerRefresh"; import { registerOpen, take as takeCross, tapped as crossTapped } from "../app/crossRefresh";
import { buildStep, unreadOf, drawSteps, DigestWalk, skipSwitch, stepTarget, type SkipStore, type Step } from "./readerSteps";
import { CONTRASTS, type ReaderContrast } from "./readerLook";
import { responseChip, responseIndex, type ResponseEntry } from "./readerResponses";
import { changedCount, chooseWalk, keepOlderTail, keepOwnPosts, knownOf, mergeFresh, READER_KEEP, type OlderResult, type SyncMemory } from "./readerSync";
import { OlderPosts } from "./readerOlderRow";
import { newWindowMemory, restartWindow, StreamWindow } from "./readerWindow";
import type { StudioListedItem } from "../studio/types";
import { bottomClearance, visibleBarRect } from "./readerBottom";
import { hostOf, limiter, markMentionsSeen, mentionBadge, mentionsLabel, mentionsSeenAt, newMentionCount, postOfMention, type SeenStore, visibleMentions } from "./readerMentions";
import { drawDigestChip } from "./readerDigestChip";
import { isFetched, settleCheck, settleFollow, recheckDue } from "./readerHeld";
import { replyPassage } from "./selectionMemory";
import { drawFollowedButton, drawFollowNote, isUnfollowedPost, selectionNotQuoted, type FollowHost } from "./readerFollow";
import { ShelfControl, type ShelfHost } from "./readerShelf";
import { drawSaving } from "./savingLine";
import { drawHeaderSlots, fetchPending } from "./readerHeaderSlots";
import { markedMoment } from "./readerMoment";
export const BLYG_READER_VIEW = "blyg-reader";

export interface ReaderData {
  posts: ReadingPost[];
  mentions: InboundMention[];
  /** One line when something was cut short or could not be read. */
  note: string;
  /** The owner's Studio origin: the only place an image may be loaded from while reading as text without a tap. */
  studioOrigin: string | null;
  /** True while the list is still arriving (the first pages, shown early). */
  partial?: boolean;
  /** True when `posts` are only the newest rows, to be merged into the list held (the walk stopped where it reached what was held). */
  incremental?: boolean;
  /** True when the Studio holds posts older than the ones read ("Load older posts" can read them). */
  moreOlder?: boolean;
  /** False when this load did not ask for the mentions: keep the ones held. */
  mentionsFetched?: boolean;
  /** Shown from the list saved by the last session, while the Studio is asked. */
  fromCache?: boolean;
}

export type ReadResult = { ok: true } | { ok: false; message: string };

/** The Studio's change counters that matter to the reader (see `GET /changes`). */
export interface ChangeMarks {
  epoch: string;
  reading: number;
  subscriptions: number;
}

export interface ReaderHost extends FollowHost, ShelfHost, DismissedHost, PostSearchHost, PostHopperHost, ReaderLinkHost, PostVersionsHost, RelatedNotesHost, ContactHost {
  /** The plugin's own version, shown at the foot of the feed so you can tell which build a device runs. */
  version: string; mentionsSeen?: SeenStore; skipRead?: SkipStore; viewed?(post: ReadingPost): void; /* a post was opened (Feed or Daily): the plugin keeps its id for the quote picker */
  /** Load the stream and the mentions, or say in words why not. */
  load(
    onProgress?: (postsSoFar: ReadingPost[]) => void,
    opts?: { known?: Map<string, string> | null; mentions?: boolean; force?: boolean; own?: boolean; ownAlways?: boolean },
  ): Promise<{ ok: true; data: ReaderData } | { ok: false; message: string }>;
  /** The list kept by the last session (for the Studio now in use), or null. Posts of other people: in the plugin's own folder, never in a note. */
  readCache(): Promise<{ posts: ReadingPost[]; mentions: InboundMention[]; savedAt: number; studioOrigin: string } | null>;
  /** Read the next older posts ("Load older posts"), or say in words why not. */
  loadOlder(): Promise<OlderResult>;
  /** Keep this list for the next session (the host waits a moment and writes once). */
  writeCache(data: { posts: ReadingPost[]; mentions: InboundMention[] }): void;
  openWeb(url: string): void;
  /** Start a reply thread to this post (the same path as "Reply to an item"). With `selection`, the reply quotes exactly that passage of the post. */
  replyTo(post: ReadingPost, selection?: string): Promise<void>;
  /** Does the owner's Studio hold this post? false: it has not fetched it (so it cannot be replied to or marked read); null: cannot be told now. */
  isImported(post: ReadingPost): Promise<boolean | null>;
  /** Ask the Studio to fetch the blyg this post belongs to now. */
  resyncBlyg(post: ReadingPost): Promise<ReadResult>;
  /** Hide a mention in the Studio (it is hidden there too, for every client). Needs the token permission `owner:manage`; the message says so when it is missing. */
  hideMention(m: InboundMention): Promise<ReadResult>;
  /** The text of what a mention is about, as a post to open: from the list when the Studio reads that blyg, else a peek at it. Null when it cannot be had. */
  mentionPost(m: InboundMention, posts: ReadingPost[]): Promise<ReadingPost | null>;
  /** A short excerpt of the owner's own item that was mentioned; null when it cannot be had. */
  ownExcerpt(itemId: string): Promise<string | null>;
  /** One of the owner's own items as a post of the reader (a quote of it is "you"); null when it is not one, or cannot be told. */
  ownPost(itemId: string): Promise<ReadingPost | null>;
  /** Look an item of another blyg up (through the owner's Studio) and open its page in the browser; false when it cannot be found. */
  openQuotedItem(origin: string, itemId: string): Promise<boolean>;
  /** The owner's own items (the replies chip): `cached` only what this session kept, `ask` that or one request, `fresh` always one request (Refresh). */
  myItems(mode: "cached" | "ask" | "fresh"): Promise<StudioListedItem[]>;
  /** Open the note of one of the owner's items in Obsidian; false when no note of this vault holds it. */
  openOwnItem(itemId: string): Promise<boolean>;
  markRead(post: ReadingPost): Promise<ReadResult>; // needs the token permission `reading:state`; the message says so when it is missing
  markUnread(post: ReadingPost): Promise<ReadResult>; autoRead(): boolean; receptionOn(): boolean; // autoRead: the setting "Mark posts as read when I open them"; receptionOn: feature `marginalia` and its "bottom" choice (Reception at the foot of your own posts)
  /** The owner's choices (settings): how a post opens, and what happens to images in the text view. */
  imageMode(): ImageMode;
  /** The font of the text view's content (the setting "Font in the reader"). */
  font(): ReaderFont;
  setFont(font: ReaderFont): Promise<void>;
  /** The contrast of the text view's reading surface (the setting "Contrast of the reading surface"). */
  contrast(): ReaderContrast;
  setContrast(contrast: ReaderContrast): Promise<void>;
  /** The feed's order and choices: kept in the settings, so they are the same after every restart. */
  filter(): FeedFilter;
  setFilter(filter: FeedFilter): Promise<void>;
  /**
   * Ask the Studio to fetch the blygs it reads now. `force`: the person tapped Refresh (a shorter pause applies than when the reader merely opens).
   * `asked: false` when it was asked too recently, or could not be asked (`reason` says why, in words).
   */
  checkForNew(force: boolean): Promise<{ asked: true; polling: number } | { asked: false; reason?: string }>;
  /** The Studio's change counters, or null when they cannot be read. The reading counter moves when the list does; the subscriptions counter when a blyg has been fetched. */
  changeMarks(): Promise<ChangeMarks | null>;
}

const keyOf = (p: ReadingPost): string => `${p.subscriptionId}/${p.remoteId}`;

export class BlygReaderView extends ItemView {
  private data: ReaderData | null = null; private unregisterCross: (() => void) | null = null;
  private tab: "stream" | "mentions" = "stream";
  private shown: ReadingPost | null = null; private readonly markBusy = { on: false }; private readonly autoRead = new AutoRead({ enabled: () => this.host.autoRead(), current: () => this.shown, live: (p) => this.live(p), mark: (p) => void this.setRead(p, true) });
  private filter: FeedFilter = { ...DEFAULT_FILTER };
  /** Keep the feed's choices (order, blyg, length, unread) in the settings: every change goes through here. */
  private saveFilter(): void {
    void this.host.setFilter({ ...this.filter });
  }
  /** What the reader remembers about reading the list, to read as little as it can (ui/readerSync.ts). */
  private sync: SyncMemory = sessionSync(); // shared with the digest's Refresh (readerStart.ts)
  /** The Studio's change counters as last seen, and when the list was last read, for the watcher below. */
  private lastMarks: ChangeMarks | null = null;
  private lastMentionsAt = 0;
  private readonly menu = { open: false }; // whether the header's menu is unfolded (kept over redraws)
  /** Whether the sort and filter choices are open (they start closed, so the header stays slim). */
  private status = "";
  /** How many things are loading right now: the refresh button and the status line show a spinner while it is above zero. */
  private busyCount = 0;
  /** True from opening until the reader's first start is over: the feed says "Loading…", not "nothing to show". */
  private loadingFirst = false;
  /** Bumped by every check for new posts, so an older check stops when a newer one starts. */
  private checking = 0;
  private headerEl: HTMLElement | null = null;
  /** What mentions have shown so far (the mentioning post, the item it was about): asked for once, a few at a time. */
  private readonly mentionInfo = new Map<string, { post: ReadingPost | null; own: string | null; done: boolean }>();
  /** The cards of the mentions tab, by the key of their post, so a read mark changed anywhere shows on them too. */
  private readonly mentionCards = new Map<string, () => void>();
  private readonly mentionSlot = limiter(4);
  private readonly mentionAsked = new Map<string, Promise<void>>();
  private bodyEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private readonly notFetched = new Set<string>(); // posts of blygs the Studio reads but has not fetched (S15-H): no reply, no read mark, whatever a peek said
  private readonly fetchChecked = new Map<string, number>(); // when each was last asked about
  /** The passage selected in the open post (kept for a moment after the selection goes, since tapping a button can clear it first), and the Reply button that shows it. */
  private selected = "";
  private replyBtn: HTMLButtonElement | null = null;
  private replyHint: HTMLElement | null = null;
  private readonly replyDock = new ReplyDock(this.contentEl, { disabled: (p) => this.replyOff(p), title: (p, q) => this.replyTitle(p, q), reply: (p) => this.doReply(p), step: (p, d) => void this.stepTo(p, d, false), canStep: (p, d) => { const w = this.stepIndex(p); return w !== null && stepTarget(w, d) !== null; } });
  private selectionTimer = 0;
  private refreshEl: HTMLButtonElement | null = null;
  private scrollEl: HTMLElement | null = null;
  private feedScroll = 0;
  private readonly cardEls = new Map<string, HTMLElement>();
  /** Which stretch of the feed is built (readerWindow.ts), and the foot that loads older posts (readerOlderRow.ts). */
  private win = newWindowMemory();
  private readonly olderPosts = new OlderPosts({ load: () => this.host.loadOlder(), data: () => this.data, replace: (posts) => this.replacePosts(posts), redraw: () => this.drawBody() });
  /**
   * Read changes made here that a reload must not undo: a list fetched just before a mark reached the Studio is stale by the time it arrives. Held
   * while the change is on its way and for ten seconds after it was accepted; dropped at once if the Studio refuses it.
   */
  private readonly readOverride = new Map<string, { value: number | null; until: number }>();
  /** The last message a refused read mark put in the status line, so a later success can take it away again. */
  private readFailure = "";
  /** Read-state changes of one post go to the Studio one after the other, in the order they were made. */
  private readonly readChain = new Map<string, Promise<void>>();
  /** Save for later (readerShelf.ts): the Save button, the saved mark and the Saved view. */
  private readonly shelfUi = new ShelfControl(() => this.host.shelf, { status: (l) => this.setStatus(l), saving: () => { if (this.statusEl?.isConnected) { this.statusEl.empty(); this.statusEl.removeClass("is-quiet"); drawSaving(this.statusEl); } }, refresh: (p) => this.refreshPost(p), body: () => void (this.shown === null && this.drawBody()), posts: () => this.data?.posts ?? [] });

  constructor(leaf: WorkspaceLeaf, private readonly host: ReaderHost) {
    super(leaf);
    this.walk.store = host.skipRead ?? null; this.filter = readFilter(host.filter()); // a saved filter from before a choice existed (or a hand-edited one) never leaves that choice undefined
  }

  override getViewType(): string {
    return BLYG_READER_VIEW;
  }
  currentPost = (): ReadingPost | null => this.shown; // the open post, for the passage dock (features: passages)
  override getDisplayText(): string {
    return "Blyg reader";
  }
  override getIcon(): string {
    return "book-open";
  }

  override async onOpen(): Promise<void> {
    this.registerInterval(window.setInterval(() => {
      if (this.checkedAt !== null && this.status.includes(" · checked ")) this.setStatus(this.checkedText());
      else if (this.updatedAt !== null && this.status.startsWith("Updated ")) this.setStatus(this.updatedText());
    }, 20_000));
    // No automatic check for new posts: the list is read when the reader opens and when the person presses Refresh (the watcher that did it every 30 s is gone).
    this.registerEvent(this.app.workspace.on("layout-change", () => this.clearBottom()));
    this.registerDomEvent(activeWindow, "resize", () => this.clearBottom()); this.registerDomEvent(activeWindow, "transitionend", () => this.clearBottom(), true); this.registerDomEvent(activeWindow, "focusout", () => this.clearBottom()); /* the floating bar moves without a layout change (keyboard, hide on scroll): measure again when it finishes moving */
    // The reader's own window (a popout has its own document; `activeDocument` can be another window than the one the reader is in).
    this.registerDomEvent(this.contentEl.ownerDocument, "selectionchange", () => this.noteSelection());
    this.unregisterCross = registerOpen("feed", () => void this.checkForNew(true, true)); this.loadingFirst = true; // until the first answer (the saved list or the Studio's): "nothing to show" is for a real empty one
    this.draw();
    // Obsidian waits for a view to finish opening before it finishes restoring the layout, so a reader tab left open would hold up the start of the whole app
    // for as long as the Studio takes to answer. Opening ends here, with the empty shell; the disk and the network are used after the layout is ready.
    this.app.workspace.onLayoutReady(() => whenIdle(() => void this.start()));
  }

  /** What follows the opening (ui/readerStart.ts): the Studio is asked only when the reader opens from nothing for the first time this session; Never throws: a failure is a status line. */
  private start(): Promise<void> {
    const forPost = (): boolean => this.shown !== null || this.returnTo.active;
    if (!forPost()) setReaderMode("feed");
    this.shelfUi.opening(); // the shelf is read once per opening of the reader
    return startReader({
      alive: () => this.contentEl.isConnected, // closed while Obsidian was still starting
      forPost,
      hasData: () => this.data !== null,
      readCache: () => this.host.readCache(),
      mine: (ask) => this.loadMine(ask ? "ask" : "cached"),
      showSaved: (saved, updating) => {
        this.useSaved(saved);
        this.setStatus(updating ? `${this.updatedText()} · updating…` : this.updatedText());
        this.draw();
      },
      walk: async () => {
        this.busy(+1);
        try {
          await this.reload(true, { walk: "full", mentions: true }); // behind the list already on screen
        } finally {
          this.busy(-1);
        }
        if (this.status.endsWith(" · updating…")) this.setStatus(this.afterReadText());
      },
      load: () => this.reload(),
      failed: () => this.setStatus("The reader could not start. Press Refresh to try again."),
    }).finally(() => {
      this.loadingFirst = false; if (takeCross("feed")) void this.checkForNew(true, true);
      if (!this.shown && !this.data) this.drawBody(); // a real empty answer: "nothing to show" now
    });
  }

  /** Start from a saved list (this device's last, or the one the digest read), without drawing; the age of it is "Updated …" until the Studio has answered. */
  private useSaved(saved: Saved | null): void {
    if (!saved) return;
    this.data = { posts: saved.posts, mentions: saved.mentions, note: "", studioOrigin: saved.studioOrigin, fromCache: true };
    this.dropGoneSource(saved.posts);
    this.updatedAt = saved.savedAt;
  }

  override async onClose(): Promise<void> {
    this.checking++; this.autoRead.cancel(); this.unregisterCross?.();
    await Promise.resolve();
  }

  // ---- state -------------------------------------------------------------------------------------------------------------------------------

  /** The font of the post's content, as a class on the pane (the text view's CSS reads it). */
  private applyFont(): void {
    const font = this.host.font();
    for (const f of ["default", "serif", "sans", "mono"] as const) this.contentEl.toggleClass(`is-font-${f}`, f === font);
    const contrast = this.host.contrast();
    for (const c of CONTRASTS) this.contentEl.toggleClass(`is-contrast-${c}`, c === contrast);
  }

  private busy(delta: number): void {
    this.busyCount = Math.max(0, this.busyCount + delta);
    this.headerEl?.toggleClass("is-busy", this.busyCount > 0);
    this.statusEl?.toggleClass("is-busy", this.busyCount > 0);
    if (this.refreshEl?.isConnected) this.refreshEl.disabled = this.busyCount > 0;
  }

  /** When the Studio was last asked to look for new posts, and what it found: shown as "checked 2 min ago" and kept current while the reader is open. */
  private checkedAt: number | null = null;
  private checkedFresh = 0; private loadFailure = "";
  private checkedText(): string {
    const ago = this.checkedAt === null ? "" : relativeTime(new Date(this.checkedAt).toISOString(), Date.now());
    return `${this.checkedFresh > 0 ? `${this.checkedFresh} new or changed post${this.checkedFresh === 1 ? "" : "s"}` : "Up to date"} · checked ${ago}`;
  }

  /** When the list was last read from the Studio (or, at the start, saved): shown as "Updated 3 min ago" until a check says more. */
  private updatedAt: number | null = null;
  private updatedText(): string {
    const ago = this.updatedAt === null ? "" : relativeTime(new Date(this.updatedAt).toISOString(), Date.now());
    return this.updatedAt === null ? "" : `Updated ${ago}`;
  }
  /** After a read: what the Studio said that needs saying (some items could not be read), else when the list was updated. */
  private afterReadText(): string {
    const note = this.data?.note ?? "";
    return note !== "" ? note : this.updatedText();
  }

  private setStatus(text: string): void {
    this.status = text;
    this.statusEl?.setText(text); this.statusEl?.toggleClass("is-long", text.length > 44); // #208: a long message (a dismissal, a refusal) wraps on a line of its own instead of being cut
    this.statusEl?.toggleClass("is-quiet", this.shown !== null && (text === this.afterReadText() || text === UNAUTHORIZED_NOTE)); // an open post never grows a box for a refused token: the list shows it
  }

  /**
   * Read the list from the Studio. `quiet`: keep the status line and leave an open post alone (its page would reload). `walk`: the whole window, or only the newest
   * rows until the walk reaches what is held (the default is chosen from what has moved, ui/readerSync.ts). `mentions`: ask for the mentions too (the whole window does).
   */
  private async reload(quiet = false, o: { walk?: "full" | "incremental"; force?: boolean; mentions?: boolean } = {}): Promise<void> {
    const walk = o.walk ?? chooseWalk(this.sync, Date.now(), this.data !== null && this.data.partial !== true, o.force === true);
    const held = this.data !== null && this.data.partial !== true ? this.data : null;
    const known = walk === "incremental" && held ? knownOf(held.posts) : null;
    const withMentions = o.mentions === true || walk === "full" || held === null || o.force === true; // a tapped Refresh asks what the Daily's does (#422, #447)
    if (!quiet) {
      this.setStatus("Loading…");
      this.busy(+1);
    }
    try {
      // The list arrives a page at a time: the first posts are shown as soon as they are there, and the status line counts what has come.
      const got = await this.host.load(quiet || known !== null ? undefined : (soFar) => {
        if (this.data === null || this.data.partial === true) {
          this.data = { posts: soFar, mentions: [], note: "", studioOrigin: this.data?.studioOrigin ?? null, partial: true };
          if (!this.shown) this.drawBody();
        }
        this.setStatus(`Loading… ${soFar.length} ${soFar.length === 1 ? "post" : "posts"} so far`);
        this.drawHeader();
      }, { known, mentions: withMentions, force: o.force === true, own: true, ownAlways: o.force === true }); this.loadFailure = got.ok ? "" : got.message; // #481: Refresh must not report "Up to date" after a failed read
      if (got.ok) {
        let posts = got.data.posts;
        if (got.data.incremental && held) {
          const changed = changedCount(posts, known ?? new Map<string, string>());
          this.sync.movedWithoutNew = this.sync.readingMoved && changed === 0;
          posts = mergeFresh(held.posts, posts, READER_KEEP);
        } else {
          // A quick look that read the whole list asked for no own posts: the held ones stay (a whole read brings them itself).
          if (known !== null && held) posts = keepOwnPosts(held.posts, posts);
          if (held) posts = keepOlderTail(held.posts, posts, got.data.moreOlder === true); // posts loaded further back stay
          this.sync.lastFullAt = Date.now();
          this.sync.readingMoved = false;
          this.sync.movedWithoutNew = false;
        }
        this.olderPosts.setMore(got.data.moreOlder);
        this.keepLocalReadState(posts);
        const mentions = got.data.mentionsFetched === false && held ? held.mentions : got.data.mentions;
        if (got.data.mentionsFetched !== false) this.lastMentionsAt = Date.now();
        this.data = { ...got.data, posts, mentions, incremental: false, fromCache: false };
        // What the first mentions show (the post and the item it is about) is fetched in the background now, a few at a time, so the Mentions tab opens filled.
        for (const m of mentions.slice(0, 8)) void this.loadMention(m);
        this.host.writeCache({ posts, mentions });
        this.dropGoneSource(posts);
        // (A post opened from the first pages keeps its own status line, e.g. "Opening the page…".)
        this.updatedAt = Date.now();
        noteListLoaded({ posts, mentions, savedAt: this.updatedAt, studioOrigin: this.data.studioOrigin ?? "" });
        if (!quiet && (this.status === "" || this.status.startsWith("Loading"))) this.setStatus(this.afterReadText());
      } else if (!quiet) {
        this.data = held;
        this.setStatus(got.message);
      } else if (this.data?.fromCache) {
        this.setStatus(got.message);
      }
    } finally {
      if (!quiet) this.busy(-1);
    }
    this.drawHeader();
    if (!this.shown) this.drawBody(); // an open post is left alone: its page would load again
  }

  /** A blyg the Studio no longer reads cannot stay chosen: the feed would be empty with no way to tell why. */
  private dropGoneSource(posts: ReadingPost[]): void {
    if (this.filter.source === null || posts.some((q) => (this.filter.source === OWN_SOURCE ? q.own === true : q.subscriptionId === this.filter.source))) return;
    this.filter.source = null;
    this.saveFilter();
  }

  /** Note what the Studio's change counters say now: did the reading list move since the last look? */
  private noteMarks(now: ChangeMarks): boolean {
    const last = this.lastMarks;
    this.lastMarks = now;
    if (last === null) return false;
    const moved = now.epoch !== last.epoch || now.reading !== last.reading || now.subscriptions !== last.subscriptions;
    if (now.reading !== last.reading || now.epoch !== last.epoch) this.sync.readingMoved = true;
    return moved;
  }

  /**
   * "Refresh": ask the Studio to fetch the blygs it reads, then watch its change counters (every one and a half seconds) and read the list ONCE when it is done: when
   * every blyg has reported (the subscriptions counter rises once per blyg fetched), after four quiet seconds once one has, or after half a minute. (The reader
   * used to read the whole list again whenever the reading counter moved, which with many blygs was dozens of reads of everything; measured in the notes.)
   */
  private async checkForNew(force: boolean, cross = false): Promise<void> {
    const run = ++this.checking;
    this.busy(+1);
    try {
      this.ownSeen.clear(); this.loadMine("fresh"); // Refresh is the one moment the owner's own items are read again
      const known = new Set((this.data?.posts ?? []).map((p) => `${keyOf(p)}/${p.version}`));
      const got = await askAndWait(this.host, { force, noteMarks: (m) => this.noteMarks(m), alive: () => run === this.checking && this.contentEl.isConnected, status: (t) => this.setStatus(t) });
      if (got.kind === "cancelled") return;
      if (got.kind === "skipped") {
        if (got.reason) this.setStatus(got.reason);
        await this.reload(true, { force });
        return;
      }
      await this.reload(true, { force }); if (this.loadFailure !== "") return void this.setStatus(this.loadFailure); // a failed read says so, never "Up to date"
      const fresh = (this.data?.posts ?? []).filter((p) => !known.has(`${keyOf(p)}/${p.version}`)).length;
      this.checkedAt = Date.now();
      this.checkedFresh = fresh;
      this.setStatus(this.checkedText()); if (force && !cross) crossTapped("feed"); // the Digest is refreshed too
    } finally {
      this.busy(-1);
    }
  }

  /** Mark read or unread: shown at once, in place; put back with the Studio's reason if it refuses. */
  private async setRead(p: ReadingPost, read: boolean): Promise<void> {
    const key = keyOf(p);
    const before = this.live(p).readVersion;
    this.showRead(key, p, read ? p.version : null, Infinity);
    const sent = (this.readChain.get(key) ?? Promise.resolve()).then(async () => {
      // Anything that goes wrong counts as a refusal: the mark is put back, and the queue for this post keeps working.
      const failed = (): ReadResult => ({ ok: false, message: "The read mark could not be changed." });
      const done = await (read ? this.host.markRead(p) : this.host.markUnread(p)).catch(failed);
      if (!done.ok) {
        this.readOverride.delete(key);
        this.showRead(key, p, before, 0);
        this.readFailure = done.message;
        this.setStatus(done.message);
      } else {
        this.readOverride.set(key, { value: read ? p.version : null, until: Date.now() + 10_000 });
        if (this.readFailure !== "" && this.status === this.readFailure) {
          this.readFailure = "";
          this.setStatus("");
        }
      }
    });
    this.readChain.set(key, sent);
    await sent;
  }

  /** The object the feed holds for this post now (a reload replaces them all). */
  private live(p: ReadingPost): ReadingPost {
    const key = keyOf(p);
    return this.data?.posts.find((q) => keyOf(q) === key) ?? p;
  }

  /** Show a read state at once, on the post and on what the feed holds, and remember it against a stale reload (`until`: how long). */
  private showRead(key: string, p: ReadingPost, value: number | null, until: number): void {
    if (until > 0) this.readOverride.set(key, { value, until });
    p.readVersion = value;
    const cur = this.live(p);
    cur.readVersion = value;
    this.refreshPost(cur);
  }

  /** A freshly loaded list is put right where this device changed a read mark a moment ago; and the open post is the new object for it. */
  private keepLocalReadState(posts: ReadingPost[]): void {
    const now = Date.now();
    for (const q of posts) {
      const key = keyOf(q);
      const o = this.readOverride.get(key);
      if (!o) continue;
      if (o.until > now) q.readVersion = o.value;
      else this.readOverride.delete(key);
    }
    const open = this.shown;
    if (open) this.shown = posts.find((q) => keyOf(q) === keyOf(open)) ?? open;
  }

  /** Redraw what shows this post, and only that: its card in the feed, or the header of the open post. */
  private refreshPost(p: ReadingPost): void {
    const card = this.cardEls.get(keyOf(p));
    if (card?.isConnected) this.fillCard(card, p);
    this.mentionCards.get(keyOf(p))?.();
    if (this.shown && keyOf(this.shown) === keyOf(p)) this.drawHeader();
  }

  // ---- drawing -----------------------------------------------------------------------------------------------------------------------------

  private draw(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("blyg-reader");
    this.applyFont();
    this.headerEl = root.createDiv({ cls: "blyg-reader-header" });
    this.bodyEl = root.createDiv({ cls: "blyg-reader-bodywrap" });
    this.drawHeader();
    this.drawBody();
    this.clearBottom();
  }

  private button(parent: HTMLElement, text: string, run: () => void | Promise<void>, opts: ButtonOpts = {}): HTMLButtonElement {
    const b = parent.createEl("button", { text, cls: `blyg-reader-btn${opts.cls ? ` ${opts.cls}` : ""}`, ...(opts.title ? { attr: { title: opts.title, "aria-label": opts.title } } : {}) });
    styleButton(b, opts, (el, icon) => this.addIcon(el, icon));
    b.addEventListener("click", () => void run());
    return b;
  }

  /** An icon of Obsidian's own set before an element's text (never an emoji character: on a phone those draw as colour pictures). */
  private addIcon(el: HTMLElement, icon: string): void {
    const span = createSpan({ cls: "blyg-reader-icon" });
    setIcon(span, icon);
    el.prepend(span);
  }

  private link(parent: HTMLElement, text: string, url: string | null): void {
    if (!frameable(url)) {
      parent.createSpan({ text });
      return;
    }
    const a = parent.createEl("a", { text, cls: "blyg-reader-link", attr: { href: url } });
    a.addEventListener("click", (e) => {
      e.preventDefault();
      this.host.openWeb(url);
    });
  }

  private drawHeader(): void {
    const h = this.headerEl;
    if (!h) return;
    h.empty();
    h.toggleClass("is-busy", this.busyCount > 0); h.toggleClass("is-post", this.shown !== null);
    this.statusEl = null;
    if (this.shown) this.drawPostHeader(h, this.shown);
    else { this.replyDock.hide(); this.drawFeedHeader(h); }
    // The feed's header draws its own status line, joined with the Refresh button; an open post has the plain line below its buttons.
    if (!this.statusEl) this.statusEl = h.createDiv({ cls: "blyg-reader-status", text: this.status });
    this.statusEl.toggleClass("is-busy", this.busyCount > 0);
    // An open post has no standing "Updated …" line (the feed has it); only what just happened shows.
    this.statusEl.toggleClass("is-quiet", this.shown !== null && (this.status === "" || this.status === this.afterReadText() || this.status === UNAUTHORIZED_NOTE));
  }

  /** Whether the open post is one of the feed's (a mention's post from a blyg the Studio does not read has no read mark and no "next"). */
  private inFeed(p: ReadingPost): boolean {
    return p.subscriptionId !== "" && (this.data?.posts.some((q) => keyOf(q) === keyOf(p)) ?? false);
  }

  /** True while the "marked read" moment plays, so a second tap or pull does not start a second one. */
  private moving = false;

  /**
   * Obsidian's bottom bar floats over the pane on a phone and its height is not something we can read from a CSS variable we know: measure where it
   * is and keep the pane's last line above it. Nothing to do where there is no such bar (a desktop).
   */
  private clearBottom(): void {
    const root = this.contentEl;
    const bar = root.ownerDocument.querySelector(".mobile-navbar");
    if (!bar?.instanceOf(HTMLElement)) {
      root.style.removeProperty("--blyg-bottom-clear");
      return;
    }
    // Not `offsetParent`: it is null for a fixed bar too, which is how the bar is drawn on a phone. A tablet's bar is `display: none`.
    const style = bar.ownerDocument.defaultView?.getComputedStyle(bar);
    const hidden = !style || style.display === "none" || style.visibility === "hidden";
    const clear = bottomClearance(root.getBoundingClientRect(), { rect: visibleBarRect(bar), hidden });
    if (clear === null) root.style.removeProperty("--blyg-bottom-clear");
    else if (root.style.getPropertyValue("--blyg-bottom-clear") !== `${clear}px`) root.style.setProperty("--blyg-bottom-clear", `${clear}px`);
  }

  /** The owner's own items, loaded when a post is opened: their replies to it make the green "You" chip. Null until loaded. */
  private mine: StudioListedItem[] | null = null;
  /** The ids of the owner's own items: a post that answers one of them is "a reply to you" (increment 8). */
  private mineIds: ReadonlySet<string> = new Set();
  private mineAsked = false;
  private responsesEl: HTMLElement | null = null;
  /** The reading column of the open post (the replies are drawn at its end). */
  private postColumn: HTMLElement | null = null;

  /** The owner's own items for the replies chip. Never by itself after the first read of the session: `cached` takes only what is held, Refresh asks `fresh`. */
  private loadMine(mode: "cached" | "ask" | "fresh"): void {
    if (mode === "ask" && this.mineAsked) return;
    if (mode !== "cached") this.mineAsked = true;
    void this.host.myItems(mode).then((items) => {
      if (mode === "cached" && items.length === 0) return;
      this.mine = items;
      this.mineIds = new Set(items.map((i) => i.id));
      if (this.filter.repliesToMe && !this.shown) {
        this.drawBody();
      }
      if (this.shown) {
        this.drawHeader();
        this.drawReplies(this.shown);
      } else if (this.tab === "stream") for (const q of this.data?.posts ?? []) this.refreshPost(q); // the green badges of the feed's cards
    }).catch(() => {
      this.mine = [];
    });
  }

  /**
   * The replies you can see, at the end of the post (where replies are read): your own highlighted, then posts of blygs you read that answer it; a tap
   * opens one. Drawn with the post, and again when your own items arrive a moment later. Nothing is drawn when nothing visible answers the post.
   */
  private drawReplies(p: ReadingPost): void {
    this.responsesEl?.remove();
    this.responsesEl = null;
    const col = this.postColumn;
    if (!col?.isConnected) return;
    const entries = this.respFor(p);
    if (entries.length === 0) return;
    const sheet = col.createDiv({ cls: "blyg-reader-responses" });
    this.responsesEl = sheet;
    sheet.createDiv({ cls: "blyg-reader-responses-title", text: `Replies you can see (${entries.length})` });
    sheet.createDiv({ cls: "blyg-reader-meta blyg-reader-responses-note", text: "Your own replies, and posts of blygs you read that answer this one. Other replies are not visible from here." });
    for (const e of entries) {
      const card = sheet.createDiv({ cls: `blyg-reader-row blyg-reader-card blyg-reader-response${e.kind === "mine" ? " is-mine" : ""}` });
      const meta = card.createDiv({ cls: "blyg-reader-meta" });
      if (e.kind === "mine") {
        meta.createSpan({ cls: "blyg-reader-badge is-mine", text: "You" });
        meta.appendText(` ${e.draft ? "draft" : "your reply"} · ${relativeTime(e.when, Date.now())}`);
        card.createDiv({ cls: "blyg-reader-excerpt", text: ownReplyExcerptOf(e.text) });
        card.addEventListener("click", () => {
          void this.host.openOwnItem(e.itemId).then((ok) => {
            if (!ok) this.setStatus("That note is not in this vault.");
          });
        });
      } else {
        meta.appendText([e.post.authorName, e.post.subscriptionTitle].filter((x): x is string => !!x).join(" · ") + ` · ${relativeTime(e.when, Date.now())}`);
        card.createDiv({ cls: "blyg-reader-excerpt", text: replyExcerptOf(e.post) });
        card.addEventListener("click", () => this.openPost(e.post, "quote"));
      }
    }
  }

  /** The order the feed has now (without "unread only"), kept while the list and the order choices stay as they are: the open post and its buttons ask for the next unread post often. */
  /** Lift every restriction of the feed (blyg, length, unread, replies to my posts) and keep the order: a remembered choice must never leave the feed looking empty with no way out. */
  private clearFilters(): void {
    this.shelfUi.view = null;
    this.filter = { ...this.filter, source: null, unreadOnly: false, length: "any", repliesToMe: false };
    this.saveFilter();
    this.drawHeader();
    this.drawBody();
  }

  /** The replies you can see, looked up per post from an index built once per list and set of own items. */
  private respMemo: { posts: ReadingPost[]; mine: StudioListedItem[]; index: (p: ReadingPost) => ResponseEntry[] } | null = null;
  private respFor(p: ReadingPost): ResponseEntry[] {
    const posts = this.data?.posts ?? [];
    const mine = this.mine ?? [];
    if (!this.respMemo || this.respMemo.posts !== posts || this.respMemo.mine !== mine) this.respMemo = { posts, mine, index: responseIndex(mine, posts) };
    return this.respMemo.index(p);
  }

  /** The keys of the posts in the list the feed showed when the open post was opened from it (its blyg, length and unread choices, or the Saved view, applied): ‹ › step through all of it. */
  private stepKeys: string[] | null = null;
  /** Where the open post is in what Next and Previous walk: the digest's whole order when it was opened from the Daily, else the feed's list. */
  private stepIndex(p: ReadingPost): Step | null {
    const digest = this.walk.where(p, (q) => this.live(q));
    if (digest) return digest;
    if (!this.data || !this.inFeed(p)) return null;
    this.stepKeys ??= (this.shelfUi.view?.map((q) => this.live(q)) ?? arrange(this.data.posts, this.filter, this.mineIds)).map(keyOf);
    const at = this.stepKeys.indexOf(keyOf(p));
    return at < 0 ? null : buildStep(this.stepKeys, at, "feed", unreadOf(this.stepKeys, this.data.posts, (q) => this.live(q)), this.walk.skipRead); // the same switch as the Daily's: Unread only walks the feed too
  }

  /** Open the post before or after the open one in that order. `markRead`: the open one counts as read first (a long press on Next). */
  private async stepTo(p: ReadingPost, delta: 1 | -1, markRead: boolean): Promise<void> {
    const where = this.stepIndex(p);
    if (!where || this.moving) return;
    const to = stepTarget(where, delta), key = to === null ? undefined : where.keys[to];
    const target = key === undefined ? null : (where.mode === "digest" ? this.walk.post(key) : null) ?? this.data?.posts.find((q) => keyOf(q) === key) ?? null;
    if (!target) return;
    this.moving = true;
    try {
      const wasUnread = markRead && isUnread(this.live(p)) && !p.withdrawn && p.own !== true;
      if (wasUnread) void this.setRead(p, true);
      if (markRead) await markedMoment(this.bodyEl, wasUnread);
      this.openPost(target, "step");
    } finally {
      this.moving = false;
    }
  }

  /** The posts you came from by following a quote to its source: Back goes to the last of them, and to the list when there is none. */
  private trail = new Trail(); private postScroll: HTMLElement | null = null; private readonly ownSeen = new Map<string, ReadingPost>(); // your own items met as a quote this session (Refresh forgets them)
  /** Set by the digest when it opens a post here: Back, once the trail is used up, returns to the digest. */
  readonly returnTo = new ReturnPoint();
  /** Set by the digest when it opens a post: Next and Previous walk the Daily's whole order (ui/readerSteps.ts). */
  readonly walk = new DigestWalk();

  private closePost(): void {
    const back = this.trail.pop();
    if (back) {
      this.openPost(back.post, "back"); if (this.postScroll) this.postScroll.scrollTop = back.top; // the place in the post you left
      return;
    }
    if (this.returnTo.run()) return;
    this.shown = null;
    this.stepKeys = null;
    this.walk.clear();
    this.drawHeader();
    this.drawBody();
  }

  /**
   * Open a post from the feed (or the next one): the page state starts afresh, the post starts at its top. `via`: "quote" follows a quote to its source
   * (the post you leave is kept for Back), "back" is that Back; anything else starts a fresh trail.
   */
  openPost(p: ReadingPost, via: "feed" | "quote" | "back" | "step" | "digest" = "feed"): void {
    if (this.shown === null) this.feedScroll = this.scrollEl?.scrollTop ?? 0;
    if (via === "quote" && this.shown) this.trail.push(this.shown, this.postScroll?.scrollTop ?? 0);
    else if (via === "feed" || via === "step" || via === "digest") this.trail.clear();
    if (via === "feed") this.walk.clear();
    if (!this.data) this.useSaved(heldList()); // the place in the feed is known when the header is first drawn: nothing moves when the list arrives
    if (via === "feed" || via === "digest") this.stepKeys = null; // the order to step through is taken from the feed as it is when a post is opened from it
    this.responsesEl = null;
    this.shown = p; this.host.viewed?.(p);
    this.selected = ""; if (this.busyCount === 0) this.setStatus(this.afterReadText()); // a message about the last post ("Saved for later.") does not follow to the next
    this.drawHeader();
    this.drawBody();
    this.loadMine("cached"); // never a request of its own: the list of your own items is read with the list
    this.checkFetched(p); this.autoRead.arm(p);
  }

  /** A post that did not come from the feed (a mention's, a quote's): ask whether the Studio really holds it, and say so in the header when it does not (S15-H). A flagged post is asked again, once, when opened after a quiet time (#329). */
  private checkFetched(p: ReadingPost): void {
    const key = keyOf(p);
    if (this.data === null || p.subscriptionId === "" || this.inFeed(p) || !recheckDue(this.notFetched.has(key), this.fetchChecked.get(key), Date.now())) return; // (no list yet: nothing is asked)
    this.fetchChecked.set(key, Date.now());
    void this.host.isImported(p).then((held) => { const changed = settleCheck(held, key, this.notFetched); const show = (): void => void (this.shown && keyOf(this.shown) === key && this.drawHeader()); if (held === false) void fetchOnce(p.subscriptionId, key, () => this.askToFetch(p), show); if (changed) show(); });
  }

  /** A follow went through: the post is taken as the Studio reads it now; Reply opens up only once it has imported the post (#323). */
  private afterFollow(p: ReadingPost): void { void settleFollow(this.host, p, keyOf, { notFetched: this.notFetched, checked: this.fetchChecked, mentions: this.mentionInfo, dropFailure: () => { if (this.readFailure !== "" && this.status === this.readFailure) this.setStatus(""); this.readFailure = ""; } }).then((np) => { if (np && this.shown && keyOf(this.shown) === keyOf(p)) { this.shown = np; this.drawHeader(); } }); }

  /** "Ask Studio to fetch": the Studio fetches that blyg, then the post is looked for again a few times (ui/readerFetch.ts). */
  private askToFetch(p: ReadingPost): Promise<void> {
    return askStudioToFetch(this.host, p, { say: (t) => this.setStatus(t), alive: () => this.contentEl.isConnected, fetched: () => (this.notFetched.delete(keyOf(p)), this.shown && keyOf(this.shown) === keyOf(p) && this.drawHeader()) });
  }

  /** What is selected inside the open post's text now (not in its header or its replies); "" when nothing. */
  private selectionInPost(): string {
    const sel = this.contentEl.ownerDocument.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
    const surface = this.contentEl.querySelector(".blyg-reader-surface .blyg-reader-body");
    const node = sel.getRangeAt(0).commonAncestorContainer;
    if (!surface || !surface.contains(node)) return "";
    return sel.toString();
  }

  /** The line under the action bar follows the selection: it says how many characters Reply will quote. */
  private noteSelection(): void {
    if (!this.shown) return;
    const now = this.selectionInPost();
    window.clearTimeout(this.selectionTimer);
    if (now.trim() !== "") {
      this.selected = now;
      // The label (and so the row) changes only when the selection has settled: while a handle is being dragged the text must not move under the finger.
      this.selectionTimer = window.setTimeout(() => this.showReplyLabel(), 500);
      return;
    }
    // Tapping the button itself can clear the selection before the tap arrives: the label and the passage stay a moment.
    this.selectionTimer = window.setTimeout(() => {
      this.selected = "";
      this.showReplyLabel();
    }, 1500);
  }

  private replySelection(): string {
    return replyPassage(this.selectionInPost(), this.selected); // `selected` is cleared by noteSelection's timer, 1.5 s after the selection went
  }

  private replyOff = (p: ReadingPost): string | null => replyOffReason(p, isFetched(this.notFetched.has(keyOf(p)), this.inFeed(p))); private replyTitle = replyTitleOf;
  private doReply(p: ReadingPost): void { const sel = this.replySelection(); void this.host.replyTo(p, sel.trim() !== "" ? sel : undefined); }

  private showReplyLabel(): void {
    const n = this.selected.trim().length;
    const hint = this.replyHint;
    if (hint?.isConnected) {
      hint.setText(n > 0 ? (this.shown && isUnfollowedPost(this.shown) ? selectionNotQuoted : `Reply quotes the ${n} selected character${n === 1 ? "" : "s"}.`) : "");
      hint.toggleClass("is-shown", n > 0);
    }
    const b = this.replyBtn, quote = n > 0 && !(this.shown && isUnfollowedPost(this.shown));
    if (b?.isConnected && this.shown) b.setAttr("title", this.replyOff(this.shown) ?? this.replyTitle(this.shown, quote));
    syncReplyUi(this.contentEl, { quote, send: n > 0, addIcon: (el, icon) => this.addIcon(el, icon) });
    if (this.shown) this.replyDock.show(this.shown, quote); else this.replyDock.hide();
  }

  private drawFeedHeader(h: HTMLElement): void {
    const row = h.createDiv({ cls: "blyg-reader-bar" });
    for (const [id, label] of [["stream", "Reading"], ["mentions", this.data ? mentionsLabel(visibleMentions(this.data.mentions).length, this.tab === "mentions" ? 0 : newMentionCount(this.data.mentions, mentionsSeenAt(this.app, this.host))) : "Mentions"]] as const) {
      this.button(row, label, () => {
        if (id === "mentions" || this.tab === "mentions") markMentionsSeen(this.app, this.host); this.tab = id; // opening and leaving the tab are both a look
        this.drawHeader();
        this.drawBody();
        // The mentions are read with the whole window, not with every quick look: when they are old, read them as the tab opens.
        if (id === "mentions" && Date.now() - this.lastMentionsAt > 60_000) void this.reload(true, { walk: "incremental", mentions: true });
      }, { active: this.tab === id });
    }
    row.createDiv({ cls: "blyg-reader-spacer" });
    const canFilter = this.tab === "stream" && this.data !== null && this.data.posts.length > 0;
    const menu: FeedMenu = { state: this.menu, repaint: () => this.drawHeader(), controls: canFilter ? (panel) => this.drawFilters(panel) : null, sources: () => this.host.openFollowed(), search: () => openPostSearch(this.app, this.host, () => this.data?.posts ?? [], (p) => this.openPost(p)), ...(this.host.openSettings ? { settings: () => this.host.openSettings?.("Reader") } : {}) };
    // The right end of the first row is the same in the feed and in the Daily (ui/DigestBar.ts): menu, Refresh, then the Feed | Digest toggle. Nothing else is drawn after the toggle: it keeps one fixed slot.
    drawMenuButton(row, menu);
    const refresh = this.button(row, "Refresh", () => void this.checkForNew(true), { cls: "blyg-reader-refresh", title: "Look for new posts" });
    this.addIcon(refresh, "refresh-cw");
    refresh.disabled = this.busyCount > 0;
    this.refreshEl = refresh;
    drawModeToggle(row, "feed", (m) => switchMode(this.leaf, m));
    // One item under the tabs: what the last check found (or what is going on), and the plugin's version.
    const bar = h.createDiv({ cls: "blyg-reader-statusrow" });
    this.statusEl = bar.createDiv({ cls: "blyg-reader-status", text: this.status });
    drawFollowedButton(bar, this.host.version);
    drawMenuPanel(h, menu); // #450: the sort and filter controls are the first thing in the unfolded menu; the hamburger folds all of it, the choices stay
  }
  /** The sort and filter controls, drawn straight into the unfolded menu (#450): two rows, the three choices side by side, then the switches as chips and "Clear". */
  private drawFilters(h: HTMLElement): void {
    if (!this.data) return;
    const controls = h.createDiv({ cls: "blyg-reader-controls" });
    const select = (label: string, options: Array<[string, string]>, value: string, set: (v: string) => void, isSet: boolean, after: () => void = () => this.drawBody()): void => {
      // A choice that differs from the start value is drawn in the accent colour, like an active chip; the others stay grey.
      const el = controls.createEl("select", { cls: `dropdown blyg-reader-select${isSet ? " is-set" : ""}`, attr: { "aria-label": label, title: label } });
      for (const [v, text] of options) el.createEl("option", { value: v, text });
      el.value = value;
      el.addEventListener("change", () => {
        set(el.value);
        this.drawHeader();
        after();
      });
    };
    select("Order", (Object.keys(SORT_LABELS) as FeedSort[]).map((k): [string, string] => [k, SORT_LABELS[k]]), this.filter.sort, (v) => { this.filter.sort = v as FeedSort; this.saveFilter(); }, this.filter.sort !== DEFAULT_FILTER.sort);
    const posts = this.data.posts;
    const ownCount = posts.filter((q) => q.own === true).length;
    select("Blyg", [["", "All blygs"], ...(ownCount > 0 ? ([[OWN_SOURCE, `My posts (${ownCount})`]] as Array<[string, string]>) : []), ...sourcesOf(posts).map((s): [string, string] => [s.id, `${s.title} (${s.count})`])], this.filter.source ?? "", (v) => {
      this.filter.source = v === "" ? null : v;
      this.saveFilter();
    }, this.filter.source !== null);
    select("Length", (Object.keys(LENGTH_LABELS) as FeedLength[]).map((k): [string, string] => [k, LENGTH_LABELS[k]]), this.filter.length, (v) => { this.filter.length = v as FeedLength; this.saveFilter(); }, this.filter.length !== DEFAULT_FILTER.length);
    drawChosenNames(controls); const chips = h.createDiv({ cls: "blyg-reader-chips" }); // #212
    const chip = (text: string, on: boolean, title: string, set: (v: boolean) => void): void => {
      const b = this.button(chips, text, () => {
        set(!on);
        this.saveFilter();
        this.drawHeader();
        this.drawBody();
      }, { active: on, cls: "blyg-reader-chip", title });
      b.setAttr("aria-pressed", String(on));
    };
    chip("Unread only", this.filter.unreadOnly, "Show only posts you have not read", (v) => { this.filter.unreadOnly = v; });
    chip("Replies to my posts", this.filter.repliesToMe, "Show only replies to your own posts", (v) => { this.filter.repliesToMe = v; });
    if (this.shelfUi.usable) chip(`Saved (${this.shelfUi.count})`, this.shelfUi.view !== null, "Show only the posts you saved for later (your shelf)", (v) => void this.shelfUi.show(v));
    drawFilterTail(chips, { shown: this.shelfUi.view?.length ?? arrange(posts, this.filter, this.mineIds).length, total: posts.length, filtered: activeFilters({ ...this.filter, sort: "newest" }) > 0, button: (text, onClick, opts) => this.button(chips, text, onClick, opts), clear: () => this.clearFilters(), markShown: shownMarker(this.shelfUi.view?.map((q) => this.live(q)) ?? arrange(posts, this.filter, this.mineIds), { setRead: (q) => this.setRead(q, true), isRead: (q) => !isUnread(this.live(q)), sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)), say: (t) => this.setStatus(t), repaint: () => { this.drawHeader(); this.drawBody(); }, busy: this.markBusy }) });
  }

  /**
   * The open post's header, two rows. The first is the far row: the way out and the post's small print. The second is the thumb row, right above
   * the text: the read mark (which also says where you are in the feed), Reply, and Previous / Next in the corner, the part the thumb reaches first.
   */
  private drawPostHeader(h: HTMLElement, p: ReadingPost): void {
    const web = frameable(p.sourceUrl) ? p.sourceUrl : null;
    const key = keyOf(p);
    const fetched = isFetched(this.notFetched.has(key), this.inFeed(p)); // false: the Studio follows this blyg but has not fetched this post (S15-H)
    const held = p.subscriptionId !== "" && fetched; // the Studio holds it; otherwise (a mention's post) there is no read mark and nothing to quote from
    const unread = isUnread(p);
    const where = this.stepIndex(p);
    // Row 1: the way out. It always leads to the reader, except after following a quote: then it leads back to the post you came from.
    const slots = drawHeaderSlots(h, { reserveFetch: fetchPending({ subscriptionId: p.subscriptionId, withdrawn: p.withdrawn, inFeed: this.inFeed(p) }), status: this.status });
    const toPost = this.trail.length > 0 || this.returnTo.active;
    this.button(slots.top, toPost ? "Back" : "Reader", () => this.closePost(), { cls: "blyg-reader-back", title: toPost ? "Back to the post you came from" : "Back to the reader" });
    if (where) skipSwitch(slots.top, where, this.walk.skipRead, () => { this.walk.skipRead = !this.walk.skipRead; this.drawHeader(); }); // (this copy shows only on a 320 px phone, where the thumb row has no room: styles.css) // the right half of that row: where the post is in what Next and Previous walk (never cut; only the list's name gives way)
    // The second line: the blyg (its name is the only link), and under it the small print, one line that gives way at its end: the saved mark, how long it takes to read (bold, first), when, and the replies chip when something answers it.
    const blygUrl = p.origin ?? (web ? new URL(web).origin : null);
    // The name opens the post's own page (what the Browser button did); a post with no page of its own opens its blyg.
    if (p.subscriptionTitle || blygUrl) this.link(slots.name, p.subscriptionTitle || new URL(blygUrl ?? "").host, web ?? blygUrl);
    const rest = slots.rest;
    this.shelfUi.mark(rest, p);
    const bits: Array<() => void> = [];
    if (!p.withdrawn) bits.push(() => rest.createEl("strong", { cls: "blyg-reader-readtime", text: readingTimeLabel(p) }));
    const when = relativeTime(p.created ?? p.observedAt, Date.now());
    if (when) bits.push(() => rest.createSpan({ text: when }));
    // Only what the read mark cannot say: the post changed since you read it, or it was withdrawn.
    if (p.own !== true && (p.withdrawn || (unread && p.readVersion !== null))) bits.push(() => rest.createSpan({ cls: "blyg-reader-unreadmark", text: p.withdrawn ? "withdrawn" : "updated since you read it" }));
    const chip = responseChip(this.respFor(p));
    if (chip) {
      bits.push(() => {
        const a = rest.createEl("a", { cls: `blyg-reader-link blyg-reader-resp${chip.mine ? " is-mine" : ""}`, text: chip.text, attr: { href: "#", role: "button", title: chip.title } });
        this.addIcon(a, "reply");
        a.addEventListener("click", (e) => {
          e.preventDefault();
          this.responsesEl?.scrollIntoView({ block: "start", behavior: "smooth" });
        });
      });
    }
    this.joined(rest, bits);
    drawDigestChip(rest, p);

    // Row 2: the thumb row. Equal room either side of Reply, so Next in the corner is not next to it.
    const row = slots.thumb;
    if (p.own === true) {
      // Your own post: no read mark; the note it came from is one tap away.
      this.button(row, "Open note", async () => {
        if (!(await this.host.openOwnItem(p.remoteId))) this.setStatus("No note in this vault holds this item (it was published from elsewhere).");
      }, { title: "Open the note this post was published from" });
    } else {
      // The read mark is the feed card's own: a ring while unread, a green check once read. Save (a bookmark) follows it, then Reply and the steps at the other end.
      this.readCheck(row, p, unread, { disabled: p.withdrawn || !held });
    }
    this.shelfUi.button(row, p, (...a) => this.button(...a)); drawSendToNote(row, p, (...a) => this.button(...a), () => this.replySelection());  // #443: the unread switch ends the left group of the thumb row (the read mark and Save keep their places)
    row.createDiv({ cls: "blyg-reader-spacer" });
    this.replyBtn = this.button(row, "Reply", () => this.doReply(p), { disabled: this.replyOff(p) !== null, cls: "blyg-reader-replybtn", title: this.replyOff(p) ?? this.replyTitle(p, false) });
    if (where) {
      row.createDiv({ cls: "blyg-reader-spacer" });
      drawSteps(row, where, { button: (...a) => this.button(...a), addIcon: (el, i) => this.addIcon(el, i), step: (d, m) => this.stepTo(p, d, m) });
    }
    // Under the bar, while a passage is selected: what Reply will quote (the button itself never changes its words).
    this.replyHint = slots.hint;
    this.showReplyLabel();
    if (p.subscriptionId !== "" && !fetched && !p.withdrawn && !isFetching(key)) {
      const note = slots.fetch;
      note.addClass("blyg-reader-fetchnote");
      note.createSpan({ text: "Your Studio has not fetched this post yet, so it cannot be replied to or marked read. " });
      this.button(note, "Ask Studio to fetch", () => this.askToFetch(p), { title: "Ask your Studio to fetch this blyg now" });
    }
    drawFollowNote(slots.follow, p, this.host, () => this.afterFollow(p));
    this.statusEl = slots.status;
  }

  /** The read mark, the same on a card and in an open post: a ring while unread, a green check once read; a tap changes it. */
  private readCheck(parent: HTMLElement, p: ReadingPost, unread: boolean, opts: { disabled?: boolean } = {}): HTMLButtonElement {
    const check = parent.createEl("button", {
      cls: `blyg-reader-check${unread ? "" : " is-read"}`,
      text: unread ? "○" : "✓",
      attr: { "aria-label": unread ? "Mark read" : "Mark unread", title: unread ? "Mark read" : "Read. Tap to mark it unread again" },
    });
    check.disabled = opts.disabled === true;
    check.addEventListener("click", (e) => {
      e.stopPropagation();
      this.autoRead.cancel(); void this.setRead(p, unread);
    });
    return check;
  }

  /** Draw the pieces of a line with " · " between them. */
  private joined(line: HTMLElement, pieces: Array<() => void>): void {
    pieces.forEach((draw, i) => {
      if (i > 0) line.createSpan({ text: " · " });
      draw();
    });
  }

  private drawBody(): void {
    const body = this.bodyEl;
    if (!body) return;
    const keepTop = this.shown === null && this.scrollEl?.isConnected ? this.scrollEl.scrollTop : 0;
    body.empty();
    this.scrollEl = null;
    if (this.shown) {
      this.drawPostBody(body, this.shown);
      return;
    }
    const scroll = body.createDiv({ cls: "blyg-reader-scroll" });
    this.scrollEl = scroll;
    const col = scroll.createDiv({ cls: "blyg-reader-column" });
    if (!this.data) {
      drawFeedStart(col, this.busyCount > 0, this.loadingFirst, connectFor(this.status, this.host, () => void this.reload()));
    } else if (this.tab === "stream") this.drawStream(col, this.data.posts);
    else this.drawMentions(col, this.data.mentions);
    col.createDiv({ cls: "blyg-reader-foot", text: `Blyg reader · plugin ${this.host.version}` });
    scroll.scrollTop = this.feedScroll > 0 ? this.feedScroll : keepTop;
    this.feedScroll = 0;
  }

  /** Older posts arrived: they join the list (the steps through the feed start again from the new order). */
  private replacePosts(posts: ReadingPost[]): void {
    this.keepLocalReadState(posts);
    this.stepKeys = null;
    if (this.data) this.data = { ...this.data, posts };
  }

  private drawStream(col: HTMLElement, posts: ReadingPost[]): void {
    this.cardEls.clear();
    if (posts.length === 0) return void col.createDiv({ cls: "blyg-reader-note", text: "Nothing to read yet. Follow a blyg with the Following button." });
    const shown = this.shelfUi.view?.map((p) => this.live(p)) ?? arrange(posts, this.filter, this.mineIds); // the Saved view keeps the shelf's own order
    if (shown.length === 0 && this.shelfUi.view !== null) col.createDiv({ cls: "blyg-reader-note", text: "Nothing saved yet. Press and hold a post, then choose “Save for later”." });
    else if (shown.length === 0) {
      const restricted = this.filter.source !== null || this.filter.unreadOnly || this.filter.length !== "any" || this.filter.repliesToMe;
      const note = col.createDiv({ cls: "blyg-reader-note", text: restricted ? "No post matches the choices in Sort & filter." : "No post matches." });
      if (restricted) this.button(note, "Clear filters", () => this.clearFilters(), { title: "Show every post again (the order stays)" });
    }
    // Only a stretch of the feed is built, and it moves as you scroll (readerWindow.ts): Obsidian's start must not pay for 200 cards, and 5000 loaded posts must not mean 5000 cards.
    restartWindow(this.win, JSON.stringify([this.filter, this.shelfUi.view !== null]));
    new StreamWindow({
      into: col.createDiv({ cls: "blyg-reader-window" }),
      scroller: this.scrollEl,
      keys: shown.map(keyOf),
      memory: this.win,
      build: (i, before) => {
        const p = shown[i] as ReadingPost;
        const card = createDiv({ cls: "blyg-reader-row blyg-reader-card" });
        before?.parentElement?.insertBefore(card, before);
        this.cardEls.set(keyOf(p), card);
        this.fillCard(card, p);
        card.addEventListener("click", () => (activeWindow.getSelection()?.toString() ?? "") === "" && this.openPost(p)); // a press that selected some text is a selection, not a tap
        quickPost(card, () => this.live(p), { open: () => this.openPost(p), related: () => openRelatedNotes(this.app, this.host, this.live(p)), contact: () => openAddContact(this.app, this.host, this.live(p)), versions: () => { const api = this.host.postVersions(); if (api) openPostVersions(this.app, api, this.live(p)); }, link: () => void this.host.linkPost(this.live(p)), hopper: () => { const api = this.host.postHoppers(); if (api) openPostHoppers(this.app, api, this.live(p)); }, reply: () => void this.host.replyTo(p), mark: (read) => void this.setRead(p, read), fetched: () => isFetched(this.notFetched.has(keyOf(p)), this.inFeed(p)), shelf: this.shelfUi.actions(p) }, this.scrollEl);
        return card;
      },
      dropped: (key) => this.cardEls.delete(key),
      footer: (into) => this.olderPosts.draw(into),
      moreLabel: (left) => `Show more posts (${left} more)`,
    });
  }

  /** One card: what a post is, at a glance. Drawn again in place when its read state changes. */
  private fillCard(card: HTMLElement, p: ReadingPost, mention: InboundMention | null = null): void {
    card.empty();
    // A post the Studio does not read (a mention's post from another blyg) has no read mark: it is neither unread nor read.
    const tracked = p.subscriptionId !== "";
    const unread = tracked && isUnread(p);
    card.toggleClass("is-unread", unread);
    card.toggleClass("is-read", tracked && !unread && !p.withdrawn && p.own !== true);
    const head = card.createDiv({ cls: "blyg-reader-cardhead" });
    const title = head.createDiv({ cls: "blyg-reader-cardtitle" });
    const source = p.subscriptionTitle || p.origin || "";
    title.createSpan({ cls: "blyg-reader-source", text: source });
    // One name when the author is the blyg ("Teo Brandt · Teo Brandt" said nothing twice), and each piece of the line stays whole: "1 min read" never breaks across two lines.
    const author = p.authorName !== null && p.authorName.trim().toLowerCase() !== source.trim().toLowerCase() ? p.authorName : null;
    const pieces = [author, relativeTime(p.created ?? p.observedAt, Date.now()), p.withdrawn ? "" : readingTimeLabel(p)].filter((x): x is string => !!x);
    if (pieces.length > 0 || this.shelfUi.marked(p)) {
      const meta = title.createDiv({ cls: "blyg-reader-meta blyg-reader-cardmeta" });
      this.shelfUi.mark(meta, p);
      pieces.forEach((piece, i) => {
        if (i > 0) meta.appendText(" · ");
        meta.createSpan({ cls: "blyg-reader-nowrap", text: piece });
      });
    }
    if (tracked && !p.withdrawn && p.own !== true) this.readCheck(head, p, unread);
    const badges = card.createDiv({ cls: "blyg-reader-badges" });
    if (p.own === true) badges.createSpan({ cls: "blyg-reader-badge is-you", text: "You", attr: { title: "One of your own posts" } });
    const toYou = mention !== null || isReplyToMine(p, this.mineIds);
    card.toggleClass("is-reply-to-you", toYou);
    if (mention) badges.createSpan({ cls: "blyg-reader-badge is-toyou", text: mentionBadge(mention.relation), attr: { title: "This post is about one of your own items" } });
    else if (toYou) badges.createSpan({ cls: "blyg-reader-badge is-toyou", text: "reply to you", attr: { title: "This post answers one of your own items" } });
    else if (p.isReply) badges.createSpan({ cls: "blyg-reader-badge", text: "reply" });
    else if (p.kind === "thread") badges.createSpan({ cls: "blyg-reader-badge", text: "thread" });
    if (p.withdrawn) badges.createSpan({ cls: "blyg-reader-badge", text: "withdrawn" });
    if (unread) badges.createSpan({ cls: "blyg-reader-badge is-new", text: p.readVersion !== null ? "updated" : "unread" });
    else if (tracked && !p.withdrawn && p.own !== true) badges.createSpan({ cls: "blyg-reader-badge is-done", text: "✓ read" });
    // The replies you can see (same rule as in an open post): green when one of them is yours.
    const chip = this.mine !== null || (this.data?.posts.length ?? 0) > 0 ? responseChip(this.respFor(p)) : null;
    if (chip) this.addIcon(badges.createSpan({ cls: `blyg-reader-badge blyg-reader-resp-badge${chip.mine ? " is-mine" : ""}`, text: chip.text, attr: { title: chip.title } }), "reply");
    if (!p.withdrawn) {
      const c = cardOf(p);
      if (c.quote) card.createDiv({ cls: "blyg-reader-quote", text: c.quote });
      if (c.source) this.addIcon(card.createDiv({ cls: "blyg-reader-quotesource", text: c.source }), "arrow-up-right");
      if (c.words) {
        // The words with a little formatting (headings and bold in bold, italics in italics): spans of text, never markup.
        const excerpt = card.createDiv({ cls: "blyg-reader-excerpt" });
        for (const run of c.runs) {
          excerpt.createSpan({ cls: `${run.bold ? "blyg-reader-b " : ""}${run.italic ? "blyg-reader-i" : ""}`.trim(), text: run.text });
          if (run.breakAfter) excerpt.createEl("br");
        }
      }
      if (c.images > 0) card.createDiv({ cls: "blyg-reader-meta", text: `${c.images} image${c.images === 1 ? "" : "s"}` });
    }
    if (mention) this.drawMentionExtras(card, mention);
  }

  /** What only a mention's card has: the item of yours it is about, and Dismiss. */
  private drawMentionExtras(card: HTMLElement, m: InboundMention): void {
    const own = this.mentionInfo.get(m.id)?.own;
    if (own) card.createDiv({ cls: "blyg-reader-meta blyg-reader-ownitem", text: `On: ${own}` });
    const actions = card.createDiv({ cls: "blyg-reader-mention-actions" });
    const dismiss = this.button(actions, "Dismiss", () => this.dismissMention(m), { cls: "blyg-reader-quiet blyg-reader-dismiss", title: "Hide this mention. It is hidden in your Studio too." });
    dismiss.addEventListener("click", (e) => e.stopPropagation());
  }

  /** A mention is a post of another blyg that is about one of your items: drawn as the same card as in the feed, with what it is about and Dismiss. */
  private drawMentions(col: HTMLElement, mentions: InboundMention[]): void {
    this.mentionCards.clear();
    const dismissedTail = drawDismissed(col, this.host, () => this.drawBody(), () => void this.reload(true, { walk: "incremental", mentions: true })); /* #444 */ const shown = visibleMentions(mentions);
    if (shown.length === 0) col.createDiv({ cls: "blyg-reader-note", text: "No one has replied to, quoted or linked to your items yet." });
    for (const m of shown) {
      const card = col.createDiv({ cls: "blyg-reader-row blyg-reader-card blyg-reader-mention" });
      const fill = (): void => this.fillMentionCard(card, m);
      fill();
      void this.loadMention(m).then(() => {
        const post = this.mentionInfo.get(m.id)?.post;
        if (post) this.mentionCards.set(keyOf(post), fill);
        fill();
      });
      card.addEventListener("click", () => {
        if ((activeWindow.getSelection()?.toString() ?? "") !== "") return;
        void this.openMention(m);
      });
    } dismissedTail();
  }

  /** The card of one mention: the mentioning post as the feed draws it; until it is there (or when it cannot be shown) a card with the author and what they did. */
  private fillMentionCard(card: HTMLElement, m: InboundMention): void {
    const info = this.mentionInfo.get(m.id);
    if (info?.post) {
      this.fillCard(card, info.post, m);
      return;
    }
    card.empty();
    card.removeClass("is-unread");
    card.removeClass("is-read");
    card.addClass("is-reply-to-you");
    const head = card.createDiv({ cls: "blyg-reader-cardhead" });
    const title = head.createDiv({ cls: "blyg-reader-cardtitle" });
    title.createSpan({ cls: "blyg-reader-source", text: m.sourceAuthorName ?? hostOf(m.sourceOrigin) ?? "Someone" });
    const when = relativeTime(m.firstSeen, Date.now());
    if (when) title.createDiv({ cls: "blyg-reader-meta blyg-reader-cardmeta", text: when });
    card.createDiv({ cls: "blyg-reader-badges" }).createSpan({ cls: "blyg-reader-badge is-toyou", text: mentionBadge(m.relation), attr: { title: "This post is about one of your own items" } });
    card.createDiv({ cls: "blyg-reader-excerpt", text: info?.done ? "Its text could not be shown here." : "…" });
    this.drawMentionExtras(card, m);
  }

  /**
   * Hide a mention: gone from the list at once, sent to the Studio meanwhile; on a refusal it comes back and the status says why. A tap on the button is not
   * a tap on the card (it must not open the post).
   */
  private async dismissMention(m: InboundMention): Promise<void> {
    const data = this.data;
    if (!data) return;
    const at = data.mentions.findIndex((x) => x.id === m.id);
    if (at < 0) return;
    data.mentions.splice(at, 1);
    this.setStatus("Mention dismissed. It is hidden in your Studio too.");
    this.drawHeader();
    this.drawBody();
    const done = await this.host.hideMention(m).catch((): ReadResult => ({ ok: false, message: "The Studio could not be reached, so the mention was not dismissed." }));
    if (done.ok) {
      this.host.writeCache({ posts: data.posts, mentions: data.mentions });
      return;
    }
    if (this.data === data && !data.mentions.some((x) => x.id === m.id)) data.mentions.splice(Math.min(at, data.mentions.length), 0, m);
    this.setStatus(done.message);
    this.drawHeader();
    this.drawBody();
  }

  /** What a mention shows, fetched once and a few at a time; a card redraws itself when its answer is there. */
  private loadMention(m: InboundMention): Promise<void> {
    const have = this.mentionInfo.get(m.id);
    if (have?.done) return Promise.resolve();
    const asked = this.mentionAsked.get(m.id);
    if (asked) return asked; // already on its way (the background fetch and a card asking at once share one request)
    const run = this.mentionSlot(async () => {
      const posts = this.data?.posts ?? [];
      const [post, own] = await Promise.all([
        postOfMention(posts, m) ?? this.host.mentionPost(m, posts).catch(() => null),
        this.host.ownExcerpt(m.targetItemId).catch(() => null),
      ]);
      this.mentionInfo.set(m.id, { post, own, done: true });
    }).finally(() => this.mentionAsked.delete(m.id));
    this.mentionAsked.set(m.id, run);
    return run;
  }

  /** Open the mentioning post like any post: the same header, the same bar below. */
  private async openMention(m: InboundMention): Promise<void> {
    await this.loadMention(m);
    const post = this.mentionInfo.get(m.id)?.post;
    if (post) this.openPost(post);
    else if (m.sourcePage) this.host.openWeb(m.sourcePage);
    else this.setStatus("That item could not be opened here.");
  }

  /** The post as text: images and markup decided before the sanitiser builds an element (see defang.ts). */
  private drawText(into: HTMLElement, p: ReadingPost): void {
    const guard = renderForeign(p.contentHtml, { trustedOrigin: this.data?.studioOrigin ?? null, mode: this.host.imageMode(), baseUrl: p.sourceUrl ?? p.origin }, sanitizeHTMLToDom);
    drawInResponseTo(into, p, this.data?.posts ?? [], (q) => this.openPost(q), (url) => this.host.openWeb(url)); drawChangeNote(into, p, this.host.postVersions(), () => { const api = this.host.postVersions(); if (api) openPostVersions(this.app, api, this.live(p)); }, isFetched(this.notFetched.has(keyOf(p)), this.inFeed(p))); drawTldr(into, p, () => this.shown !== null && keyOf(this.shown) === keyOf(p)); if (guard.blocked > 0) this.button(into, `Load images (${guard.blocked})`, () => guard.loadAll(), { cls: "blyg-reader-loadall" });
    const body = into.createDiv({ cls: "blyg-reader-body" });
    body.appendChild(guard.fragment); this.nameQuoteSources(body, p);
    routeOwnLinks(body, (id) => this.host.openOwnItem(id), (url) => this.host.openWeb(url)); // a link to one of my own items opens its note, not the web viewer
  }

  /**
   * Under each quote of another blyg's item say where it comes from, as far as the post and the Studio can tell. The quote carries the item's id, the
   * origin of a REMOTE source (the post's own blyg is the source when there is none) and, when the author gave one, a label: the quoter's own name for
   * the quoted item, which a reader may use as the anchor text of its attribution line and for nothing else (spec 0.4 §10.1).
   *   - a post of a blyg you read: "label · Author · Blog", a tap opens it here (Back returns to this post);
   *   - another blyg's item: "label · host", a tap looks the item up through your Studio and opens its page in the browser;
   *   - your own item: "You, in your own item", a tap opens it here as your own post (Back returns; "Open note" there opens the vault note).
   * Text only, set as text.
   */
  private nameQuoteSources(body: HTMLElement, p: ReadingPost): void {
    for (const quote of Array.from(body.querySelectorAll("blockquote.blyg-transclusion"))) {
      if (!quote.instanceOf(HTMLElement)) continue;
      const id = quote.getAttribute("data-blyg-id") ?? "";
      const label = (quote.getAttribute("data-blyg-label") ?? "").trim();
      const origin = quote.getAttribute("data-blyg-origin") ?? p.origin;
      const from = postOfQuote(this.data?.posts ?? [], id);
      const link = (text: string, title: string, open: () => void): void => {
        const line = quote.createDiv({ cls: "blyg-quote-source is-link", text, attr: { role: "link", tabindex: "0", title } });
        this.addIcon(line, "arrow-up-right");
        line.addEventListener("click", open);
        line.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
      };
      if (from && !(from.subscriptionId === p.subscriptionId && from.remoteId === p.remoteId)) {
        const who = [from.authorName, from.subscriptionTitle].filter((x): x is string => !!x && x !== "").join(" · ");
        link(from.own === true ? ownSourceText(label) : `${[label, who].filter((x) => x !== "").join(" · ") || "Open the post"}`, "Open this post here (Back returns to this post)", () => this.openPost(from, "quote"));
        continue;
      }
      if (id === "") continue;
      const seen = this.ownSeen.get(id); const ownLink = (own: ReadingPost): void => link(ownSourceText(label), "Open your own item here (Back returns to this post)", () => this.openPost(own, "quote"));
      if (seen) { ownLink(seen); continue; } // known already: the line is there with the text, so nothing moves under a place Back restores
      void this.host.ownPost(id).then((own) => {
        if (!quote.isConnected) return;
        if (own) {
          this.ownSeen.set(id, own); ownLink(own);
        } else if (origin) {
          let host = "";
          try {
            host = new URL(origin).host;
          } catch {
            return;
          }
          link(`${[label, host].filter((x) => x !== "").join(" · ")}`, "Look this item up and open its page in the browser", () => {
            void this.host.openQuotedItem(origin, id).then((ok) => {
              if (!ok) this.setStatus("That item could not be found.");
            });
          });
        }
      }).catch(() => undefined);
    }
  }

  private drawPostBody(body: HTMLElement, p: ReadingPost): void {
    const scroll = body.createDiv({ cls: "blyg-reader-scroll blyg-reader-surface" });
    const col = scroll.createDiv({ cls: "blyg-reader-column" }); this.postColumn = col; this.postScroll = scroll;
    this.drawText(col, p);
    this.drawReplies(p);
    if (this.host.receptionOn()) drawOwnReception(col, p, { mentions: this.data?.mentions ?? [], post: (m) => this.mentionInfo.get(m.id)?.post ?? postOfMention(this.data?.posts ?? [], m), load: (m) => this.loadMention(m), open: (m) => void this.openMention(m) });
  }
}
