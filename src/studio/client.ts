// Blygger Studio's owner API (contract 5), over the plugin's own http adapter. Statuses are returned as typed results; only network failures
// and timeouts throw (HttpError). The shapes are read defensively: an answer that is not what the plugin expects is an "error", never a guess.
// Every call except the manifest and `capabilities` first passes the contract gate: a Studio that does not speak contract 5 is refused before
// anything is sent to it (docs/plans/S16-contract-5.md §3.2).
import { redact } from "../platform/redact";
import { readWireStub, stubForWire, type StubTarget } from "./stub";
import type { StudioHttp, StudioResponse } from "./http";
import type { StudioCapabilities, StudioCommandDone, StudioFailure, StudioHit, StudioImported, StudioHopper, StudioItem, StudioItemKind, StudioListedItem, StudioManifest, StudioMediaDone, StudioPeek, StudioPreview, StudioProblem, StudioResolvedQuote, StudioResponsesMode, StudioResult, StudioSubscription } from "./types";
import { contractVerdict, incompatibleMessage, type ContractVerdict } from "./version";
import { OPERATION, TANGLE_CONTRACT, contractAtLeast, offers } from "./capabilities";
import { readShelf, readShelvedRow, SHELF_OPERATIONS, type Shelf, type ShelfEntry, type ShelfPutResult } from "./shelf";
import { readFollowed, readProposal, type StudioFollowAnswer, type StudioFollowed } from "./subscriptions";
import type { StudioUpdateState } from "./updateState";
import { readContact, type StudioContact } from "./contacts";
import { readQuoteFreshness, type QuoteFreshnessReport } from "./quoteFreshness";
import { readInboundMention, readOwnReadingEntry, readReadingPost, type InboundMention, type ReadingPost } from "./reading";

/** What the gate remembers about a Studio's contract (per plugin session, so a publish does not ask every time); "Check connection" asks again. */
export interface ContractCache {
  get(): ContractVerdict | undefined;
  set(verdict: ContractVerdict | undefined): void;
}
export const createContractCache = (): ContractCache => {
  let held: ContractVerdict | undefined;
  return { get: () => held, set: (v) => void (held = v) };
};
/** One cache slot per Studio address inside a store the plugin keeps for the session (a changed address never inherits another Studio's verdict). */
export const contractCacheFor = (store: Map<string, ContractVerdict>, key: string): ContractCache => ({
  get: () => store.get(key),
  set: (v) => void (v === undefined ? store.delete(key) : store.set(key, v)),
});

export interface StudioClient {
  /** Public, no credentials: the manifest at {host}{mount}/blyg.json. */
  manifest(): Promise<StudioResult<StudioManifest>>;
  /** `GET /api/capabilities` (any valid token): which API contract the Studio speaks. Not behind the gate (it feeds it). */
  capabilities(): Promise<StudioResult<StudioCapabilities>>;
  getItem(id: string): Promise<StudioResult<StudioItem>>;
  createItem(input: { kind: StudioItemKind; contentMd: string; stubOf?: StubTarget }): Promise<StudioResult<StudioItem>>;
  /**
   * Set the working copy; `kind` only while the item has never been published (Studio answers 409 after). `stubOf` makes the thread a reply to
   * that target (null: not a reply any more); left out, the reply target is not touched. `expectedRevision` is the revision the caller read:
   * a `conflict` means the item changed in the Studio since. The answer carries the new revision.
   */
  updateItem(id: string, input: { contentMd: string; kind?: StudioItemKind; stubOf?: StubTarget | null }, expectedRevision: number): Promise<StudioResult<StudioItem>>;
  preview(input: { contentMd: string; kind: StudioItemKind; itemId?: string }): Promise<StudioResult<StudioPreview>>;
  /** Deletes an item that was never published (a draft). The Studio refuses (409) for a published one: a published address stays for good. */
  deleteItem(id: string, expectedRevision: number): Promise<StudioResult<null>>;
  /**
   * Upload an image and attach it to an item (`POST /media`, multipart): the Studio keeps it with the item, so the published version retains it.
   * `expectedRevision` is the revision the caller holds; the answer carries the next one (unchanged for a duplicate). Needs `owner:draft`,
   * and `owner:publish` too when the item is already published.
   */
  uploadMedia(input: { itemId: string; expectedRevision: number; bytes: ArrayBuffer; name: string; mime: string; alt: string }): Promise<StudioResult<StudioMediaDone>>;
  /** Publishes the working copy as the next version. Studio makes a new version even when nothing changed: callers check first. */
  publish(id: string, note: string | undefined, expectedRevision: number, opts?: { tangle?: boolean }): Promise<StudioResult<StudioCommandDone>>;
  /** Does this Studio's API make new items from a thread's `![[+ …]]` spans and `[[+ …]]` placeholders (contract 6 and later, V1-C)? False when that cannot be shown. */
  tangleSupported(): Promise<boolean>;
  withdraw(id: string, note: string | undefined, expectedRevision: number): Promise<StudioResult<StudioCommandDone>>;
  /** For the connection check: proves the token works and says how many items there are (`GET /items/summary`). */
  countItems(): Promise<StudioResult<number>>;
  /**
   * Every item of the owner's (drafts, published, withdrawn), with its working copy, for the import (roadmap S7). Pages through the list,
   * at most `ITEM_PAGES` pages of `ITEM_PAGE`: `complete` is false when there were more. A row the plugin cannot read is skipped and counted.
   */
  listItems(): Promise<StudioResult<{ items: StudioListedItem[]; complete: boolean; unreadable: number }>>;
  /** Which of these addresses are items of a blyg, and which item: `POST /api/peek/links` (at most 40 at a time). Needs `owner:read`. */
  classifyLinks(urls: string[]): Promise<StudioResult<Array<{ url: string; target: { origin: string; id: string } | null }>>>;
  /** One item of any blyg, read from its own site without subscribing. Needs `owner:read`. */
  peekItem(origin: string, id: string): Promise<StudioResult<StudioPeek>>;
  /** The change notes of an imported item: `GET /api/imports/{sub}/{id}/history` (read only, `owner:read`), one `{version, note}` per changelog entry that has a note. */
  /** #266: the versions of an imported item with their dates and change notes (`GET /api/imports/{sub}/{id}/history`, `owner:read`), newest first. */
  importedHistory(subscriptionId: string, id: string): Promise<StudioResult<{ current: number; withdrawn: boolean; entries: Array<{ version: number; at: string; note: string | null; generated: boolean }> }>>;
  /** #266: the Markdown of one earlier version of an imported item (`GET /api/imports/{sub}/{id}/versions/{v}`, `owner:read`). */
  importedVersion(subscriptionId: string, id: string, version: number): Promise<StudioResult<{ version: number; contentMd: string; note: string | null }>>;
  importedNotes(subscriptionId: string, id: string): Promise<StudioResult<{ notes: Array<{ version: number; note: string }> }>>;
  /** #268: the published versions of one of the owner's own items, newest first, with their text (`GET /api/items/{id}/versions`, `owner:read`); `complete` is false when the walk stopped at its page cap. */
  listItemVersions(id: string): Promise<StudioResult<{ versions: Array<{ version: number; publishedAt: string; note: string | null; contentMd: string; withdrawn: boolean }>; complete: boolean }>>;
  /** #265: which quotes of one of the owner's threads have newer versions (`GET /api/items/{id}/freshness`, `owner:read`). Read only: nothing is refreshed (the Studio's refresh publishes). */
  itemFreshness(id: string): Promise<StudioResult<QuoteFreshnessReport>>;
  /** A subscription (whose blyg it is, and its title). Needs `owner:read`. */
  getSubscription(id: string): Promise<StudioResult<StudioSubscription>>;
  /** Every blyg the Studio follows (`GET /subscriptions`, `owner:read`); `complete` is false when the walk stopped at its page cap with more to read. */
  listSubscriptions(): Promise<StudioResult<{ subscriptions: StudioFollowed[]; complete: boolean }>>;
  /** Follow a blyg by address (`POST /subscriptions`, `owner:manage`). Without `confirm` the Studio only proposes (`state: "proposal"`, nothing is created); with `confirm: true` it creates the subscription and starts importing. Already followed: `rejected`, status 409. */
  createSubscription(url: string, opts?: { confirm?: boolean; title?: string; wholeBlyg?: boolean }): Promise<StudioResult<StudioFollowAnswer>>;
  /** Give a subscription a name of your own, or `null` to hand the name back to its source (`PATCH /subscriptions/{id}`, `owner:manage`). */
  updateSubscription(id: string, patch: { title: string | null }): Promise<StudioResult<StudioFollowed>>;
  /** Stop following (`DELETE /subscriptions/{id}`, `owner:manage`). The Studio drops that blyg's imported posts with their hopper memberships, signals and read state; see UNFOLLOW_EFFECT. */
  deleteSubscription(id: string): Promise<StudioResult<{ ok: true }>>;
  /** The owner's hoppers, oldest first (roadmap S13). Needs `owner:read`. */
  listHoppers(): Promise<StudioResult<StudioHopper[]>>;
  /** The ids of the owner's own items in one hopper (rows of `GET /hoppers/{id}/memberships` under `~own`); `complete` is false when the walk stopped at its page cap with more to read. Needs `owner:read`. */
  hopperMembers(hopperId: string): Promise<StudioResult<{ ids: string[]; complete: boolean }>>;
  /** Put one of the owner's items into a hopper; doing it twice changes nothing. Needs `owner:manage`. */
  addToHopper(hopperId: string, itemId: string, subscriptionId?: string): Promise<StudioResult<null>>;
  /** #264: whether a hopper holds one item of a blyg the owner reads (`GET /hoppers/{id}/memberships`, walked); `complete` is false when the walk stopped at its page cap, so a "no" is not certain. Needs `owner:read`. */
  hopperHolds(hopperId: string, subscriptionId: string, remoteId: string): Promise<StudioResult<{ held: boolean; complete: boolean }>>;
  /** Take one of the owner's items out of a hopper; doing it twice changes nothing. Needs `owner:manage`. */
  removeFromHopper(hopperId: string, itemId: string, subscriptionId?: string): Promise<StudioResult<null>>;
  /** The quote picker's list: this Studio's items and the ones imported from blygs the owner reads. An empty `q` lists the newest. */
  search(input: { q?: string; source?: "all" | "mine" | "imported"; limit?: number }): Promise<StudioResult<{ items: StudioHit[] }>>;
  /**
   * How many verified, not hidden inbound mentions point at this item (other blygs quoting, linking or answering it). Asks for the item's own
   * rows (`targetItemId`) and pages through them, at most `MENTION_PAGES` pages: `complete` is false when there were more.
   */
  countMentions(itemId: string): Promise<StudioResult<{ count: number; complete: boolean }>>;
  /** An imported item (its HTML is what a reader of this Studio sees, and what a passage is chosen from). */
  getImported(subscriptionId: string, id: string): Promise<StudioResult<StudioImported>>;
  /** POC (S15): the posts the owner reads, newest first as the Studio orders them (`GET /reading/imported`, `owner:read`), at most `maxPages` pages of 50. */
  listReading(
    maxPages?: number,
    onPage?: (postsSoFar: ReadingPost[]) => void,
    opts?: { pageSize?: number; stopAfter?: (pageRows: ReadingPost[]) => boolean; cursor?: string },
  ): Promise<StudioResult<{ posts: ReadingPost[]; complete: boolean; unreadable: number; stopped: boolean; next: string | null }>>;
  /** POC (S15): inbound mentions of the owner's items (`GET /mentions?direction=inbound`, `owner:read`), verified or still pending, not hidden (failed and gone ones are left out). */
  listInboundMentions(maxPages?: number, targetItemId?: string): Promise<StudioResult<{ mentions: InboundMention[]; complete: boolean; unreadable: number }>>;
  /** #444: the inbound mentions the owner hid (`hidden: true`, verified), newest first as the Studio lists them: to show them for reference and to restore one. */
  listHiddenMentions(maxPages?: number): Promise<StudioResult<{ mentions: InboundMention[]; complete: boolean; unreadable: number }>>;
  /** POC (S15): mark one version of a post read. Needs the token scope `reading:state`, which the plugin's token does not carry today: a 403 comes back as `forbidden`. */
  markRead(subscriptionId: string, remoteId: string, version: number): Promise<StudioResult<{ readVersion: number | null }>>;
  /** S15: mark a post unread again (`DELETE /reading/{sub}/{id}/read`, `reading:state`). */
  markUnread(subscriptionId: string, remoteId: string): Promise<StudioResult<{ readVersion: number | null }>>;
  /** S15: hide one inbound mention (`PATCH /mentions/{id}` with `hidden`, `owner:manage`), or show it again. The Studio keeps it hidden for every client, its own pages included. */
  hideMention(id: string, hidden: boolean): Promise<StudioResult<{ hidden: boolean }>>;
  /** S15: ask the Studio to fetch every blyg it reads now (`POST /subscriptions/poll`, `owner:manage`). The fetch runs in the background; `polling` is how many. */
  pollSubscriptions(): Promise<StudioResult<{ polling: number }>>;
  /** S15-H: ask the Studio to fetch one blyg it reads now (`POST /subscriptions/{id}/resync`, needs `owner:manage`); `changed` is how many items that changed. */
  resyncSubscription(id: string): Promise<StudioResult<{ changed: number }>>;
  /** Increment 8b: the owner's own posts among the newest entries of the Studio's merged reading list (`GET /reading`, `owner:read`), at most `maxPages` pages of 50. */
  listOwnReading(maxPages?: number): Promise<StudioResult<{ posts: ReadingPost[] }>>;
  /** SH1: the shelf with its revision (`GET /shelf`, `owner:read`). `ok` with null: this Studio does not list the operation (a Studio before the shelf), so nothing was asked. */
  getShelf(): Promise<StudioResult<Shelf | null>>;
  /** SH1: replace the shelf (`PUT /shelf`, `owner:manage`) if it is still at `expectedRevision`; a 409 answers `stale` with the list as it is now. Never sent without a revision. `absent`: no shelf here. */
  putShelf(entries: ShelfEntry[], expectedRevision: number): Promise<ShelfPutResult>;
  /** SH1: the shelved posts (`GET /reading?shelf=true`, `owner:read`), in the shelf's order: one page, no write. `ok` with null: no shelf on this Studio. */
  listShelved(): Promise<StudioResult<{ posts: ReadingPost[] } | null>>;
  /** S15: the Studio's change counters (`GET /changes`, `owner:read`): cheap, to see whether the reading list moved without walking it. */
  /** `GET /changes`. `ok` with null: this Studio does not list that operation (contract 6 removed it), so nothing was asked. */
  changes(): Promise<StudioResult<{ epoch: string; domains: Record<string, number> } | null>>;
  /** The address book (#275). Null value: this Studio has no address book. `create` needs `owner:manage`; `resolve` asks the Studio to read the person's blyg and bind its identifiers (best effort). */
  contacts(): Promise<StudioResult<StudioContact[] | null>>;
  createContact(input: { handle: string; name: string; url: string }): Promise<StudioResult<StudioContact>>;
  resolveContact(id: string): Promise<StudioResult<null>>;
  /** #272: set who sees the item's list of responses (`PATCH /items/{id}`, `owner:draft`; no new version, nothing else changes). `expectedRevision` is the revision the caller read; a `conflict` means the item changed since. */
  setResponses(id: string, responses: StudioResponsesMode, expectedRevision: number): Promise<StudioResult<StudioItem>>;
  /** `GET /update-state`: the newest Studio release the Studio itself has seen. Null value: this Studio does not offer it (nothing is shown then). */
  updateState(): Promise<StudioResult<StudioUpdateState | null>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Problems a preview names (`errors`, `linkErrors`), or that a refusal carries in `details`. */
function problemsOf(json: unknown): StudioProblem[] {
  if (!isRecord(json)) return [];
  const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
  const details = isRecord(json.details) ? json.details : {};
  const raw = [...listOf(json.errors), ...listOf(json.linkErrors), ...listOf(details.errors), ...listOf(details.linkErrors)];
  return raw.flatMap((e): StudioProblem[] => {
    if (!isRecord(e)) return [];
    const reason = str(e.reason);
    if (reason === null) return [];
    const directive = str(e.directive);
    return [{ ...(directive !== null ? { directive: directive.slice(0, 80) } : {}), reason: reason.slice(0, 200) }];
  });
}

/** Studio's error code (`{code, message, details}`), or null. */
const codeOf = (res: StudioResponse): string | null => (isRecord(res.json) ? str(res.json.code) : null);

/** Studio's own words for a refusal, shortened and with anything token-shaped removed. */
/** What a refused token says wherever the raw failure text would reach the screen. */
export const UNAUTHORIZED_NOTE = "The Studio did not accept the token. Check it in Settings → Blyg → Check connection.";

function apiMessage(res: StudioResponse, token: string | null): string {
  const message = isRecord(res.json) && typeof res.json.message === "string" ? res.json.message : "";
  return redact(message, token ? [token] : []).slice(0, 300);
}

function quotesOf(json: unknown): StudioResolvedQuote[] {
  if (!isRecord(json) || !Array.isArray(json.transclusions)) return [];
  return (json.transclusions as unknown[]).flatMap((t): StudioResolvedQuote[] => {
    if (!isRecord(t) || typeof t.id !== "string" || typeof t.version !== "number") return [];
    const exact = isRecord(t.selector) ? str(t.selector.exact) : null;
    return [{ id: t.id, version: t.version, passage: exact, origin: str(t.origin) }];
  });
}

function readHit(json: unknown): StudioHit | null {
  if (!isRecord(json)) return null;
  const { id, kind, version, label, excerpt, source } = json;
  if (typeof id !== "string" || typeof version !== "number" || (kind !== "fragment" && kind !== "thread")) return null;
  if (source !== "mine" && source !== "imported") return null;
  return { id, kind, version, label: str(label) ?? "", excerpt: str(excerpt) ?? "", source, subscriptionId: str(json.subscriptionId), sourceTitle: str(json.sourceTitle) };
}

const MENTION_PAGE = 100;
const ITEM_PAGE = 100;
const ITEM_PAGES = 50;
const HOPPER_PAGE = 100;
const HOPPER_PAGES = 10;
const SUBSCRIPTION_PAGE = 100;
const SUBSCRIPTION_PAGES = 10;
/** The Studio's name for the owner's own items in a hopper (upstream `OWN_SUBSCRIPTION`). */
const OWN = "~own";
const PRIVATE_ITEM_MESSAGE = "This item is private in the Studio (the notebook). This plugin does not publish, edit or withdraw private items. Nothing was sent.";
const MENTION_PAGES = 5;

export function readItem(json: unknown): StudioItem | null {
  if (!isRecord(json)) return null;
  const { id, revision, kind, status, version, contentMd, dirty } = json;
  if (typeof id !== "string" || typeof version !== "number" || typeof contentMd !== "string" || typeof dirty !== "boolean") return null;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return null;
  if (status !== "draft" && status !== "public" && status !== "withdrawn") return null;
  if (kind !== "fragment" && kind !== "thread") return null;
  let published: StudioItem["published"] = null;
  if (isRecord(json.published)) {
    const p = json.published;
    if (typeof p.version === "number" && typeof p.contentMd === "string" && typeof p.contentHash === "string") {
      published = { version: p.version, contentMd: p.contentMd, contentHtml: str(p.contentHtml) ?? "", contentHash: p.contentHash, note: str(p.note) };
    }
  }
  const responses = json.responses === "default" || json.responses === "show" || json.responses === "hide" ? json.responses : null;
  return { id, revision, kind, status, version, contentMd, dirty, created: str(json.created), updated: str(json.updated), stubOf: readWireStub(json.stubOf), ...(responses ? { responses } : {}), published };
}

/** A row of the owner's item list: an item plus its creation time; null when it is not in the expected form. */
export function readListedItem(json: unknown): StudioListedItem | null {
  const item = readItem(json);
  if (!item || !isRecord(json)) return null;
  const created = str(json.created) ?? "";
  return { ...item, created };
}

/** `{page: {nextCursor}}` of a list answer: the cursor, null for the last page, undefined when the answer is not in that form. */
function nextCursorOf(json: unknown): string | null | undefined {
  if (!isRecord(json) || !isRecord(json.page)) return undefined;
  const next = json.page.nextCursor;
  return next === null ? null : typeof next === "string" && next !== "" ? next : undefined;
}

export function createStudioClient(deps: { http: StudioHttp; token: string; gate?: ContractCache }): StudioClient {
  const { http, token } = deps;
  const gateCache = deps.gate ?? createContractCache();

  /** Map a non-success answer to a failure; the caller reads the success itself. */
  const failure = (res: StudioResponse): StudioFailure => {
    const message = apiMessage(res, token);
    const code = codeOf(res);
    // The Studio's own word for it is a bare "unauthorized": never shown as it is. One calm sentence for every place that falls back on a failure's message.
    if (res.status === 401) return { kind: "unauthorized", message: UNAUTHORIZED_NOTE };
    if (res.status === 403) return { kind: "forbidden", message };
    if (res.status === 404) return { kind: "not-found" };
    if (res.status === 409 && code === "revision-conflict") {
      const details = isRecord(res.json) && isRecord(res.json.details) ? res.json.details : {};
      return { kind: "conflict", itemId: str(details.itemId) ?? "", expectedRevision: typeof details.expectedRevision === "number" ? details.expectedRevision : 0 };
    }
    if (res.status === 409 && code === "tangle-confirmation-required") {
      const details = isRecord(res.json) && isRecord(res.json.details) ? res.json.details : {};
      const parts = Array.isArray(details.parts) ? details.parts.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
      const count = typeof details.count === "number" ? details.count : parts.length;
      return { kind: "rejected", status: 409, message, problems: [], code: "tangle-confirmation-required", tangle: { count, parts } };
    }
    if (res.status === 429) return { kind: "error", status: 429, message: "The Studio is limiting requests. Wait a minute and try again." };
    if (res.status >= 400 && res.status < 500) return { kind: "rejected", status: res.status, message, problems: problemsOf(res.json), ...(code ? { code } : {}) };
    return { kind: "error", status: res.status, message };
  };
  const unreadable = (res: StudioResponse): StudioFailure => ({ kind: "error", status: res.status, message: "The Studio's answer is not in the form this plugin expects." });

  const itemResult = (res: StudioResponse, okStatuses: number[]): StudioResult<StudioItem> => {
    if (!okStatuses.includes(res.status)) return failure(res);
    // Contract 7: a private item (the Studio's notebook) is not this plugin's to publish, edit or withdraw: refused, nothing sent.
    if (isRecord(res.json) && res.json.status === "private") return { kind: "rejected", status: res.status, message: PRIVATE_ITEM_MESSAGE, problems: [] };
    const item = readItem(res.json);
    return item ? { kind: "ok", value: item } : unreadable(res);
  };

  /**
   * Read a cursor-paged list: follow `page.nextCursor` until it is null, at most `maxPages` pages. A relevant change in the middle of a walk
   * answers 409 `cursor-expired`: the walk is thrown away and started again from page 1, once (never appended to the old prefix); a second
   * expiry is reported. `complete` is false when the page cap was hit with more to read.
   */
  async function walk<T>(path: string, query: Record<string, string>, pageSize: number, maxPages: number, readRow: (row: unknown) => T | null, onPage?: (rowsSoFar: T[]) => void, stopAfter?: (pageRows: T[]) => boolean, from: string | null = null): Promise<StudioResult<{ rows: T[]; complete: boolean; unreadable: number; stopped?: boolean; next?: string | null }>> {
    for (let restart = 0; restart < 2; restart++) {
      const rows: T[] = [];
      let skipped = 0;
      let cursor: string | null = from; // a walk that continues an earlier one ("load older") starts at that cursor
      let expired = false;
      for (let page = 0; page < maxPages; page++) {
        const before = rows.length;
        const res: StudioResponse = await http.send(token, { area: "api", path, query: { ...query, limit: String(pageSize), ...(cursor !== null ? { cursor } : {}) } });
        if (res.status === 409 && codeOf(res) === "cursor-expired") {
          if (from !== null) return { kind: "error", status: 409, message: "The list changed since it was last read." }; // not restartable: the caller starts again from the top
          expired = true;
          break;
        }
        if (res.status !== 200) return failure(res);
        if (!isRecord(res.json) || !Array.isArray(res.json.items)) return unreadable(res);
        for (const row of res.json.items as unknown[]) {
          const read = readRow(row);
          if (read === null) skipped++;
          else rows.push(read);
        }
        const next = nextCursorOf(res.json);
        if (next === undefined) return unreadable(res);
        try {
          onPage?.([...rows]); // what has arrived so far, for a progress line and a first look; a listener that throws must not break the walk
        } catch {
          /* ignored */
        }
        if (next === null) return { kind: "ok", value: { rows, complete: true, unreadable: skipped } };
        // The caller may know that nothing new lies further on (the list is newest first): stop, and say it was a choice, not a cut-off.
        if (stopAfter?.(rows.slice(before))) return { kind: "ok", value: { rows, complete: false, unreadable: skipped, stopped: true } };
        cursor = next;
      }
      if (!expired) return { kind: "ok", value: { rows, complete: false, unreadable: skipped, next: cursor } };
    }
    return { kind: "error", status: 409, message: "The list kept changing while it was being read. Try again in a moment." };
  }

  const capabilities = async (): Promise<StudioResult<StudioCapabilities>> => {
    const res = await http.send(token, { area: "api", path: "/capabilities" });
    if (res.status !== 200) return failure(res);
    if (!isRecord(res.json) || typeof res.json.contractVersion !== "string") return unreadable(res);
    const operations = Array.isArray(res.json.operations) ? res.json.operations.filter((o): o is string => typeof o === "string") : null;
    return { kind: "ok", value: { contractVersion: res.json.contractVersion, operations } };
  };

  /** Null when the Studio speaks a supported contract; otherwise why not. Asks once per session (the cache), and again after "Check connection". */
  const refusal = async (): Promise<StudioFailure | null> => {
    let verdict = gateCache.get();
    if (verdict === undefined) {
      const caps = await capabilities();
      if (caps.kind === "ok") verdict = contractVerdict(caps.value.contractVersion, caps.value.operations);
      else if (caps.kind === "not-found" || (caps.kind === "rejected" && caps.status === 405)) verdict = { kind: "studio-older", contract: null };
      else return caps;
      gateCache.set(verdict);
    }
    return verdict.kind === "ok" ? null : { kind: "incompatible", which: verdict.kind, message: incompatibleMessage(verdict.kind) };
  };
  /** Wraps a call so that it only goes out to a Studio of a supported contract. */
  const guard = <A extends unknown[], R>(call: (...args: A) => Promise<StudioResult<R>>) => async (...args: A): Promise<StudioResult<R>> => (await refusal()) ?? call(...args);

  const inner = {
    manifest: async (): Promise<StudioResult<StudioManifest>> => {
      const res = await http.send(null, { area: "public", path: "/blyg.json" });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json)) return unreadable(res);
      const { generator, blyg, site, title } = res.json;
      if (typeof blyg !== "string") return unreadable(res);
      return { kind: "ok", value: { generator: str(generator) ?? "", protocol: blyg, site: str(site) ?? "", title: str(title) ?? "" } };
    },

    getItem: async (id: string) => {
      return itemResult(await http.send(token, { area: "api", path: `/items/${encodeURIComponent(id)}` }), [200]);
    },

    createItem: async ({ kind, contentMd, stubOf }: { kind: StudioItemKind; contentMd: string; stubOf?: StubTarget }) => {
      const body = { mode: "blank", kind, contentMd, ...(stubOf ? { stubOf: stubForWire(stubOf) } : {}) };
      return itemResult(await http.send(token, { method: "POST", area: "api", path: "/items", body }), [201, 200]);
    },

    updateItem: async (id: string, { contentMd, kind, stubOf }: { contentMd: string; kind?: StudioItemKind; stubOf?: StubTarget | null }, expectedRevision: number) => {
      const body = { contentMd, expectedRevision, ...(kind ? { kind } : {}), ...(stubOf === undefined ? {} : { stubOf: stubOf === null ? null : stubForWire(stubOf) }) };
      return itemResult(await http.send(token, { method: "PATCH", area: "api", path: `/items/${encodeURIComponent(id)}`, body }), [200]);
    },

    uploadMedia: async ({ itemId, expectedRevision, bytes, name, mime, alt }: { itemId: string; expectedRevision: number; bytes: ArrayBuffer; name: string; mime: string; alt: string }): Promise<StudioResult<StudioMediaDone>> => {
      const fields: Record<string, string> = { itemId, expectedRevision: String(expectedRevision), inline: "true", ...(alt !== "" ? { alt } : {}) };
      const res = await http.send(token, { method: "POST", area: "api", path: "/media", multipart: { fields, file: { field: "file", name, mime, bytes } } });
      if (res.status !== 201 && res.status !== 200) return failure(res);
      const json = res.json;
      if (!isRecord(json) || typeof json.id !== "string" || typeof json.url !== "string") return unreadable(res);
      return { kind: "ok", value: { id: json.id, url: json.url, mime: str(json.mime) ?? mime, duplicate: json.duplicate === true, revision: typeof json.revision === "number" ? json.revision : null } };
    },

    deleteItem: async (id: string, expectedRevision: number): Promise<StudioResult<null>> => {
      // Contract 5 wants a JSON body on DELETE (S16 plan §2); whether Obsidian's requestUrl sends it on iOS is a device step (T1).
      const res = await http.send(token, { method: "DELETE", area: "api", path: `/items/${encodeURIComponent(id)}`, body: { expectedRevision } });
      return res.status === 200 ? { kind: "ok", value: null } : failure(res);
    },

    preview: async ({ contentMd, kind, itemId }: { contentMd: string; kind: StudioItemKind; itemId?: string }): Promise<StudioResult<StudioPreview>> => {
      const res = await http.send(token, { method: "POST", area: "api", path: "/preview", body: { contentMd, kind, ...(itemId ? { itemId } : {}) } });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || typeof res.json.html !== "string") return unreadable(res);
      return { kind: "ok", value: { html: res.json.html, problems: problemsOf(res.json), quotes: quotesOf(res.json) } };
    },

    publish: async (id: string, note: string | undefined, expectedRevision: number, opts: { tangle?: boolean } = {}): Promise<StudioResult<StudioCommandDone>> => {
      const res = await http.send(token, { method: "POST", area: "api", path: `/items/${encodeURIComponent(id)}/publish`, body: { expectedRevision, ...(note ? { note } : {}), ...(opts.tangle ? { tangle: true } : {}), ...(contractAtLeast(gateCache.get(), 7, 0) ? { visibility: "public" } : {}) } });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || typeof res.json.version !== "number" || typeof res.json.revision !== "number") return unreadable(res);
      const warning = str(res.json.warning);
      const parts = Array.isArray(res.json.parts) ? res.json.parts.flatMap((p): Array<{ id: string; version: number }> => (isRecord(p) && typeof p.id === "string" && typeof p.version === "number" ? [{ id: p.id, version: p.version }] : [])) : null;
      return { kind: "ok", value: { version: res.json.version, revision: res.json.revision, ...(warning ? { warning: warning.slice(0, 300) } : {}), ...(parts ? { parts } : {}) } };
    },

    withdraw: async (id: string, note: string | undefined, expectedRevision: number): Promise<StudioResult<StudioCommandDone>> => {
      const res = await http.send(token, { method: "POST", area: "api", path: `/items/${encodeURIComponent(id)}/withdraw`, body: { expectedRevision, ...(note ? { note } : {}) } });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || typeof res.json.version !== "number" || typeof res.json.revision !== "number") return unreadable(res);
      return { kind: "ok", value: { version: res.json.version, revision: res.json.revision } };
    },

    search: async ({ q, source, limit }: { q?: string; source?: "all" | "mine" | "imported"; limit?: number }): Promise<StudioResult<{ items: StudioHit[] }>> => {
      const query: Record<string, string> = { limit: String(limit ?? 20), source: source ?? "all" };
      if (q && q.trim() !== "") query.q = q.trim();
      const res = await http.send(token, { area: "api", path: "/search", query });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || !Array.isArray(res.json.items)) return unreadable(res);
      return { kind: "ok", value: { items: (res.json.items as unknown[]).flatMap((row) => readHit(row) ?? []) } };
    },

    getImported: async (subscriptionId: string, id: string): Promise<StudioResult<StudioImported>> => {
      const res = await http.send(token, { area: "api", path: `/imports/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(id)}` });
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.version !== "number" || typeof j.contentHtml !== "string" || (j.kind !== "fragment" && j.kind !== "thread")) return unreadable(res);
      return { kind: "ok", value: { id, kind: j.kind, version: j.version, state: j.state === "tombstone" ? "tombstone" : "current", contentHtml: j.contentHtml, ...(typeof j.contentMd === "string" ? { contentMd: j.contentMd } : {}), row: j } };
    },

    importedNotes: async (subscriptionId: string, id: string): Promise<StudioResult<{ notes: Array<{ version: number; note: string }> }>> => {
      const res = await http.send(token, { area: "api", path: `/imports/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(id)}/history` });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || !Array.isArray(res.json.changelog)) return unreadable(res);
      const notes = (res.json.changelog as unknown[]).flatMap((e) => (isRecord(e) && typeof e.version === "number" && typeof e.note === "string" && e.note.trim() !== "" ? [{ version: e.version, note: e.note }] : []));
      return { kind: "ok", value: { notes } };
    },

    importedHistory: async (subscriptionId: string, id: string) => {
      const res = await http.send(token, { area: "api", path: `/imports/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(id)}/history` });
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.current !== "number" || !Array.isArray(j.changelog)) return unreadable(res);
      const entries = (j.changelog as unknown[]).flatMap((e) => (isRecord(e) && typeof e.version === "number" && typeof e.at === "string" ? [{ version: e.version, at: e.at, note: typeof e.note === "string" && e.note.trim() !== "" ? e.note.trim() : null, generated: e.generated === true }] : []));
      return { kind: "ok", value: { current: j.current, withdrawn: j.withdrawn === true, entries: entries.sort((a, b) => b.version - a.version) } } as const;
    },

    importedVersion: async (subscriptionId: string, id: string, version: number) => {
      const res = await http.send(token, { area: "api", path: `/imports/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(id)}/versions/${version}` });
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.version !== "number" || typeof j.contentMd !== "string") return unreadable(res);
      return { kind: "ok", value: { version: j.version, contentMd: j.contentMd, note: typeof j.note === "string" && j.note.trim() !== "" ? j.note.trim() : null } } as const;
    },

    listItemVersions: async (id: string) => {
      const walked = await walk(`/items/${encodeURIComponent(id)}/versions`, {}, 50, 6, (row) =>
        isRecord(row) && typeof row.version === "number" && typeof row.contentMd === "string" ? { version: row.version, publishedAt: typeof row.publishedAt === "string" ? row.publishedAt : "", note: typeof row.note === "string" && row.note.trim() !== "" ? row.note.trim() : null, contentMd: row.contentMd, withdrawn: row.kind === "withdrawn" } : null,
      );
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { versions: [...walked.value.rows].sort((a, b) => b.version - a.version), complete: walked.value.complete } } as const;
    },

    itemFreshness: async (id: string) => {
      const res = await http.send(token, { area: "api", path: `/items/${encodeURIComponent(id)}/freshness` });
      if (res.status !== 200) return failure(res);
      const report = readQuoteFreshness(res.json);
      return report === null ? unreadable(res) : ({ kind: "ok", value: report } as const);
    },

    countMentions: async (itemId: string): Promise<StudioResult<{ count: number; complete: boolean }>> => {
      const walked = await walk("/mentions", { direction: "inbound", targetItemId: itemId }, MENTION_PAGE, MENTION_PAGES, (row) => (isRecord(row) ? row : null));
      if (walked.kind !== "ok") return walked;
      const count = walked.value.rows.filter((row) => row.targetItemId === itemId && row.status === "verified" && row.hidden !== true).length;
      return { kind: "ok", value: { count, complete: walked.value.complete } };
    },

    listReading: async (maxPages = 4, onPage?: (postsSoFar: ReadingPost[]) => void, opts?: { pageSize?: number; stopAfter?: (pageRows: ReadingPost[]) => boolean; cursor?: string }) => {
      const walked = await walk("/reading/imported", {}, Math.min(100, opts?.pageSize ?? 50), maxPages, readReadingPost, onPage, opts?.stopAfter, opts?.cursor ?? null);
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { posts: walked.value.rows, complete: walked.value.complete, unreadable: walked.value.unreadable, stopped: walked.value.stopped === true, next: walked.value.next ?? null } } as const;
    },

    listInboundMentions: async (maxPages = 2, targetItemId?: string) => {
      // `targetItemId` (an inbound-only filter of the list) asks for one item's mentions, so a blyg with many mentions does not push this item's off the pages read.
      const walked = await walk("/mentions", { direction: "inbound", ...(targetItemId ? { targetItemId } : {}) }, MENTION_PAGE, maxPages, readInboundMention);
      if (walked.kind !== "ok") return walked;
      // Verified and still waiting for the Studio's check (#422): the reader's own list (`visibleMentions`) and the Daily's Letters already take both, and a response whose source the Studio has not
      // verified yet is still a response; failed and gone ones are not shown.
      const mentions = walked.value.rows.filter((m) => (m.status === "verified" || m.status === "pending") && !m.hidden);
      return { kind: "ok", value: { mentions, complete: walked.value.complete, unreadable: walked.value.unreadable } } as const;
    },

    listHiddenMentions: async (maxPages = 3) => {
      const walked = await walk("/mentions", { direction: "inbound" }, MENTION_PAGE, maxPages, readInboundMention);
      if (walked.kind !== "ok") return walked;
      const mentions = walked.value.rows.filter((m) => m.status === "verified" && m.hidden);
      return { kind: "ok", value: { mentions, complete: walked.value.complete, unreadable: walked.value.unreadable } } as const;
    },

    markRead: async (subscriptionId: string, remoteId: string, version: number) => {
      const res = await http.send(token, { method: "PUT", area: "api", path: `/reading/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(remoteId)}/read`, body: { version } });
      // No `readAt`: the Studio then applies the read always. A client time would let a read that looks older than the Studio's last "unread" clear be ignored.
      if (res.status !== 200) return failure(res);
      const readVersion = isRecord(res.json) && typeof res.json.readVersion === "number" ? res.json.readVersion : null;
      return { kind: "ok", value: { readVersion } } as const;
    },

    markUnread: async (subscriptionId: string, remoteId: string) => {
      const res = await http.send(token, { method: "DELETE", area: "api", path: `/reading/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(remoteId)}/read` });
      if (res.status !== 200) return failure(res);
      return { kind: "ok", value: { readVersion: null } } as const;
    },

    hideMention: async (id: string, hidden: boolean) => {
      const res = await http.send(token, { method: "PATCH", area: "api", path: `/mentions/${encodeURIComponent(id)}`, body: { hidden } });
      if (res.status !== 200) return failure(res);
      return { kind: "ok", value: { hidden: isRecord(res.json) && typeof res.json.hidden === "boolean" ? res.json.hidden : hidden } } as const;
    },

    pollSubscriptions: async () => {
      const res = await http.send(token, { method: "POST", area: "api", path: "/subscriptions/poll", body: {} });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || typeof res.json.polling !== "number") return unreadable(res);
      return { kind: "ok", value: { polling: res.json.polling } } as const;
    },

    listOwnReading: async (maxPages = 2) => {
      // Contract 6.2 (Studio 0.69.0; 6.0.0 answers the parameter with a 400, so it is not sent there): the Studio's default order (pace-layered) rewrites its whole stored reading order, two rows a post, on the first read after any change, and every poll is one.
      // The plugin sorts the list itself, so it asks for "newest", which writes nothing (measured: docs/CLOUDFLARE-LOAD.md). Contract 5 has no such order and is asked as before.
      const verdict = gateCache.get();
      const walked = await walk("/reading", contractAtLeast(verdict, 6, 2) ? { order: "newest" } : {}, 50, maxPages, readOwnReadingEntry);
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { posts: walked.value.rows } } as const;
    },

    resyncSubscription: async (id: string) => {
      const res = await http.send(token, { method: "POST", area: "api", path: `/subscriptions/${encodeURIComponent(id)}/resync`, body: {} });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json)) return unreadable(res);
      return { kind: "ok", value: { changed: typeof res.json.changed === "number" ? res.json.changed : 0 } } as const;
    },

    getShelf: async (): Promise<StudioResult<Shelf | null>> => {
      if (!offers(gateCache.get(), SHELF_OPERATIONS.get)) return { kind: "ok", value: null };
      const res = await http.send(token, { area: "api", path: "/shelf" });
      if (res.status !== 200) return failure(res);
      const shelf = readShelf(res.json);
      return shelf ? { kind: "ok", value: shelf } : unreadable(res);
    },

    putShelf: async (entries: ShelfEntry[], expectedRevision: number): Promise<ShelfPutResult> => {
      const verdict = gateCache.get();
      // The listed operations are those this token may call: a Studio that lists `getShelf` but not `putShelf` has the shelf and a token without `owner:manage`.
      if (!offers(verdict, SHELF_OPERATIONS.put)) return offers(verdict, SHELF_OPERATIONS.get) ? { kind: "forbidden", message: "" } : { kind: "absent" };
      const res = await http.send(token, { method: "PUT", area: "api", path: "/shelf", body: { entries, expectedRevision } });
      if (res.status === 409 && codeOf(res) === "revision-conflict") {
        const current = isRecord(res.json) && isRecord(res.json.details) ? readShelf(res.json.details.current) : null;
        return current ? { kind: "stale", current } : unreadable(res);
      }
      if (res.status !== 200) return failure(res);
      const shelf = readShelf(res.json);
      return shelf ? { kind: "ok", value: shelf } : unreadable(res);
    },

    listShelved: async () => {
      if (!offers(gateCache.get(), SHELF_OPERATIONS.get)) return { kind: "ok", value: null } as const;
      // order=newest as for the own list (listOwnReading): the shelf keeps its own order, and the default order must never be what a read asks for.
      const walked = await walk("/reading", { shelf: "true", ...(contractAtLeast(gateCache.get(), 6, 2) ? { order: "newest" } : {}) }, 50, 1, readShelvedRow);
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { posts: walked.value.rows } } as const;
    },

    changes: async () => {
      // Whether the Studio has the operation is read from what it lists, not from its version (capabilities.ts). The guard has just filled the cache.
      if (!offers(gateCache.get(), OPERATION.changes)) return { kind: "ok", value: null } as const;
      const res = await http.send(token, { area: "api", path: "/changes" });
      // The Studio was updated to contract 6 while the plugin ran: it listed the operation when it was asked, and has dropped it since. Ask again next time.
      if (res.status === 404) gateCache.set(undefined);
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.epoch !== "string" || !isRecord(j.domains)) return unreadable(res);
      const domains: Record<string, number> = {};
      for (const [k, v] of Object.entries(j.domains)) if (typeof v === "number") domains[k] = v;
      return { kind: "ok", value: { epoch: j.epoch, domains } } as const;
    },

    setResponses: async (id: string, responses: StudioResponsesMode, expectedRevision: number) => {
      return itemResult(await http.send(token, { method: "PATCH", area: "api", path: `/items/${encodeURIComponent(id)}`, body: { responses, expectedRevision } }), [200]);
    },

    contacts: async (): Promise<StudioResult<StudioContact[] | null>> => {
      if (!offers(gateCache.get(), OPERATION.listContacts)) return { kind: "ok", value: null } as const;
      const res = await http.send(token, { area: "api", path: "/contacts" });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || !Array.isArray(res.json.contacts)) return unreadable(res);
      return { kind: "ok", value: (res.json.contacts as unknown[]).flatMap((row) => readContact(row) ?? []) } as const;
    },

    createContact: async (input: { handle: string; name: string; url: string }): Promise<StudioResult<StudioContact>> => {
      const res = await http.send(token, { method: "POST", area: "api", path: "/contacts", body: input });
      if (res.status !== 201 && res.status !== 200) return failure(res);
      const contact = readContact(res.json);
      return contact ? { kind: "ok", value: contact } : unreadable(res);
    },

    resolveContact: async (id: string): Promise<StudioResult<null>> => {
      const res = await http.send(token, { method: "POST", area: "api", path: `/contacts/${encodeURIComponent(id)}/resolve` });
      return res.status === 200 ? { kind: "ok", value: null } : failure(res);
    },

    updateState: async (): Promise<StudioResult<StudioUpdateState | null>> => {
      if (!offers(gateCache.get(), OPERATION.updateState)) return { kind: "ok", value: null } as const;
      const res = await http.send(token, { area: "api", path: "/update-state" });
      if (res.status === 404) return { kind: "ok", value: null } as const;
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json)) return unreadable(res);
      return { kind: "ok", value: { latestSeen: str(res.json.updateLatestSeen), checkedAt: str(res.json.updateCheckedAt) } } as const;
    },

    listItems: async (): Promise<StudioResult<{ items: StudioListedItem[]; complete: boolean; unreadable: number }>> => {
      const walked = await walk("/items", {}, ITEM_PAGE, ITEM_PAGES, readListedItem);
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { items: walked.value.rows, complete: walked.value.complete, unreadable: walked.value.unreadable } };
    },

    classifyLinks: async (urls: string[]) => {
      const res = await http.send(token, { method: "POST", area: "api", path: "/peek/links", body: { urls } });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || !Array.isArray(res.json.links)) return unreadable(res);
      const links = (res.json.links as unknown[]).flatMap((row) => {
        if (!isRecord(row) || typeof row.url !== "string") return [];
        const t = row.target;
        const target = isRecord(t) && typeof t.origin === "string" && typeof t.id === "string" ? { origin: t.origin, id: t.id } : null;
        return [{ url: row.url, target }];
      });
      return { kind: "ok" as const, value: links };
    },

    peekItem: async (origin: string, id: string): Promise<StudioResult<StudioPeek>> => {
      const res = await http.send(token, { area: "api", path: "/peek", query: { origin, id } });
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.id !== "string" || typeof j.origin !== "string" || typeof j.version !== "number") return unreadable(res);
      const kind = j.kind === "fragment" || j.kind === "thread" || j.kind === "withdrawn" ? j.kind : null;
      if (kind === null) return unreadable(res);
      return { kind: "ok", value: { origin: j.origin, id: j.id, kind, version: j.version, contentHtml: str(j.contentHtml) ?? "", url: str(j.url) ?? "", subscriptionId: str(j.subscriptionId) } };
    },

    getSubscription: async (id: string): Promise<StudioResult<StudioSubscription>> => {
      const res = await http.send(token, { area: "api", path: `/subscriptions/${encodeURIComponent(id)}` });
      if (res.status !== 200) return failure(res);
      const j = res.json;
      if (!isRecord(j) || typeof j.id !== "string" || typeof j.origin !== "string") return unreadable(res);
      return { kind: "ok", value: { id: j.id, kind: j.kind === "rss" ? "rss" : "blyg", origin: j.origin, title: str(j.title) ?? "" } };
    },

    listSubscriptions: async (): Promise<StudioResult<{ subscriptions: StudioFollowed[]; complete: boolean }>> => {
      const walked = await walk("/subscriptions", {}, SUBSCRIPTION_PAGE, SUBSCRIPTION_PAGES, readFollowed);
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { subscriptions: walked.value.rows, complete: walked.value.complete } };
    },

    createSubscription: async (url: string, opts?: { confirm?: boolean; title?: string; wholeBlyg?: boolean }): Promise<StudioResult<StudioFollowAnswer>> => {
      const body: Record<string, unknown> = { url };
      if (opts?.confirm === true) body.confirm = true;
      if (opts?.title !== undefined) body.title = opts.title;
      if (opts?.wholeBlyg === true) body.wholeBlyg = true;
      const res = await http.send(token, { method: "POST", area: "api", path: "/subscriptions", body });
      if (res.status === 200) {
        const proposal = readProposal(res.json);
        return proposal ? { kind: "ok", value: { state: "proposal", proposal } } : unreadable(res);
      }
      if (res.status !== 201) return failure(res);
      const subscription = readFollowed(res.json);
      return subscription ? { kind: "ok", value: { state: "created", subscription } } : unreadable(res);
    },

    updateSubscription: async (id: string, patch: { title: string | null }): Promise<StudioResult<StudioFollowed>> => {
      const res = await http.send(token, { method: "PATCH", area: "api", path: `/subscriptions/${encodeURIComponent(id)}`, body: { title: patch.title } });
      if (res.status !== 200) return failure(res);
      const subscription = readFollowed(res.json);
      return subscription ? { kind: "ok", value: subscription } : unreadable(res);
    },

    deleteSubscription: async (id: string): Promise<StudioResult<{ ok: true }>> => {
      const res = await http.send(token, { method: "DELETE", area: "api", path: `/subscriptions/${encodeURIComponent(id)}` });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || res.json.ok !== true) return unreadable(res);
      return { kind: "ok", value: { ok: true } };
    },

    listHoppers: async (): Promise<StudioResult<StudioHopper[]>> => {
      const walked = await walk("/hoppers", {}, HOPPER_PAGE, HOPPER_PAGES, (row): StudioHopper | null =>
        isRecord(row) && typeof row.id === "string" && typeof row.name === "string" ? { id: row.id, name: row.name, slug: str(row.slug), public: row.public === true } : null,
      );
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: walked.value.rows };
    },

    hopperMembers: async (hopperId: string): Promise<StudioResult<{ ids: string[]; complete: boolean }>> => {
      const walked = await walk(`/hoppers/${encodeURIComponent(hopperId)}/memberships`, {}, HOPPER_PAGE, HOPPER_PAGES, (row): string | null =>
        isRecord(row) && row.subscriptionId === OWN && typeof row.remoteId === "string" ? row.remoteId : null,
      );
      if (walked.kind !== "ok") return walked;
      // Rows of imported items (other subscriptions) are not members we can name; they are skipped, not counted as unreadable here.
      return { kind: "ok", value: { ids: walked.value.rows, complete: walked.value.complete } };
    },

    hopperHolds: async (hopperId: string, subscriptionId: string, remoteId: string): Promise<StudioResult<{ held: boolean; complete: boolean }>> => {
      const walked = await walk(`/hoppers/${encodeURIComponent(hopperId)}/memberships`, {}, HOPPER_PAGE, HOPPER_PAGES, (row): boolean | null => (isRecord(row) && typeof row.subscriptionId === "string" && typeof row.remoteId === "string" ? row.subscriptionId === subscriptionId && row.remoteId === remoteId : null));
      if (walked.kind !== "ok") return walked;
      return { kind: "ok", value: { held: walked.value.rows.some((r) => r), complete: walked.value.complete } };
    },

    addToHopper: async (hopperId: string, itemId: string, subscriptionId: string = OWN): Promise<StudioResult<null>> => {
      const res = await http.send(token, { method: "PUT", area: "api", path: `/hoppers/${encodeURIComponent(hopperId)}/items/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(itemId)}` });
      return res.status === 200 ? { kind: "ok", value: null } : failure(res);
    },

    removeFromHopper: async (hopperId: string, itemId: string, subscriptionId: string = OWN): Promise<StudioResult<null>> => {
      const res = await http.send(token, { method: "DELETE", area: "api", path: `/hoppers/${encodeURIComponent(hopperId)}/items/${encodeURIComponent(subscriptionId)}/${encodeURIComponent(itemId)}` });
      return res.status === 200 ? { kind: "ok", value: null } : failure(res);
    },

    countItems: async (): Promise<StudioResult<number>> => {
      const res = await http.send(token, { area: "api", path: "/items/summary" });
      if (res.status !== 200) return failure(res);
      if (!isRecord(res.json) || typeof res.json.all !== "number") return unreadable(res);
      return { kind: "ok", value: res.json.all };
    },
  };

  return {
    manifest: inner.manifest,
    capabilities,
    getItem: guard(inner.getItem),
    createItem: guard(inner.createItem),
    updateItem: guard(inner.updateItem),
    preview: guard(inner.preview),
    uploadMedia: guard(inner.uploadMedia),
    deleteItem: guard(inner.deleteItem),
    publish: guard(inner.publish),
    tangleSupported: async (): Promise<boolean> => (await refusal()) === null && contractAtLeast(gateCache.get(), TANGLE_CONTRACT.major, TANGLE_CONTRACT.minor),
    withdraw: guard(inner.withdraw),
    countItems: guard(inner.countItems),
    listItems: guard(inner.listItems),
    listReading: guard(inner.listReading),
    listInboundMentions: guard(inner.listInboundMentions),
    listHiddenMentions: guard(inner.listHiddenMentions),
    markRead: guard(inner.markRead),
    markUnread: guard(inner.markUnread),
    hideMention: guard(inner.hideMention),
    pollSubscriptions: guard(inner.pollSubscriptions),
    resyncSubscription: guard(inner.resyncSubscription),
    listOwnReading: guard(inner.listOwnReading),
    changes: guard(inner.changes),
    updateState: guard(inner.updateState),
    setResponses: guard(inner.setResponses),
    contacts: guard(inner.contacts),
    createContact: guard(inner.createContact),
    resolveContact: guard(inner.resolveContact),
    getShelf: guard(inner.getShelf),
    putShelf: async (entries: ShelfEntry[], expectedRevision: number): Promise<ShelfPutResult> => (await refusal()) ?? inner.putShelf(entries, expectedRevision),
    listShelved: guard(inner.listShelved),
    classifyLinks: guard(inner.classifyLinks),
    peekItem: guard(inner.peekItem),
    importedNotes: guard(inner.importedNotes),
    importedHistory: guard(inner.importedHistory),
    importedVersion: guard(inner.importedVersion),
    listItemVersions: guard(inner.listItemVersions),
    itemFreshness: guard(inner.itemFreshness),
    getSubscription: guard(inner.getSubscription),
    listSubscriptions: guard(inner.listSubscriptions),
    createSubscription: guard(inner.createSubscription),
    updateSubscription: guard(inner.updateSubscription),
    deleteSubscription: guard(inner.deleteSubscription),
    listHoppers: guard(inner.listHoppers),
    hopperMembers: guard(inner.hopperMembers),
    hopperHolds: guard(inner.hopperHolds),
    addToHopper: guard(inner.addToHopper),
    removeFromHopper: guard(inner.removeFromHopper),
    search: guard(inner.search),
    countMentions: guard(inner.countMentions),
    getImported: guard(inner.getImported),
  };
}
