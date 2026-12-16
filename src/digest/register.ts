// Wires the Daily into the plugin: the view, the command, the ribbon icon. The Daily is made of editions (edition.ts): the records of the current ones are
// kept in plugin storage (`digest-editions.json`, ids only). New file so main.ts only grows by one call.
import { saveEditionLinks } from "../app/editionLinksEntry";
import { normalizePath, type Plugin } from "obsidian";
import { BLYG_READER_VIEW, BlygReaderView } from "../ui/ReaderView";
import { BLYG_DAILY_VIEW, BlygDailyView, type DigestHost } from "../ui/DigestView";
import type { InboundMention, ReadingPost } from "../studio/reading";
import { Editions, cachedStories, recordSections } from "./editionHost";
import { keyFactsOf } from "./keyFacts";
import { useReaderMode, type ModeStore } from "../ui/readerMode";
import { placedSection } from "./placement";
import { setDigestChips } from "../ui/readerDigestChip";
import { sectionOfPost } from "./postSection";
import { requestJump } from "./scrollMemory";
import type { ReaderFont } from "../ui/readerFonts";
import { Notice } from "obsidian";
import type { Keychain } from "../platform/ports";
import type { RawTransport } from "../platform/http";
import type { BlygSettings } from "../settings/schema";
import { DigestConfirmModal, DigestConsentModal, DigestTimeModal } from "../ui/DigestModals";
import { trailText } from "./trailText";
import { setConsentGate } from "./consentGate";
import { setSyncCheck } from "./syncCheck";
import { editorIdFor, withEditor } from "./editorRun";
import { cachedSections as cachedSectionsOf, clearBodies, normaliseEndpoint } from "./llm";
import { TextModal } from "../ui/TextModal";
import { emptyStore, parseStore, type LlmDeps, type LlmStore } from "./llm";
import { History } from "./history";
import { setTldrProvider } from "./tldrPort";
import { setChangeNoteSource } from "./changeNotePort";
import { tldrOf } from "./tldr";
import { ChangeNotes, type NoteDeps } from "./changeNotes";
import { autoDue, keyUsable } from "./autoWrite";
import { createDigestRefresh, type DigestReader } from "../app/readerRefresh";
import { openPluginSettings } from "../app/pluginSettings";
import { showReaderMode } from "../app/openReaderMode";
import { noteDigestRead } from "../app/sessionList";
import { sessionSync } from "../ui/readerStart";
import { SyncedDigest, type SyncFs } from "./sync/store";
import { dataPort, type DataIo } from "./sync/dataPort";
import { sharedStore, writeShared } from "./sync/aiWrite";
import { deviceId } from "./sync/device";
import { checkLines, syncLines } from "./sync/line";
import { digestReport, type HostFacts, type PageFacts } from "./report";
import { recordFactsOf } from "./reportFacts";
import { MAX_KEY_BYTES } from "./sync/dataKey";
import { seedSaved } from "../ui/readerStart";
import { VersionMap } from "./versionMap";
import { PostPool } from "./editionPosts";
import { latestCutoff, nextCutoff, EDITION_MS } from "./edition";
import { type EventRef } from "obsidian";
import type { ShelfFacade } from "../app/shelfService";
import type { PhotoSource } from "../ui/digestPhoto";

export interface DigestDeps {
  /** The reader's saved list (plugin storage), or null. */
  /** The reader's font setting (the digest follows it). */
  font: () => ReaderFont;
  /** The Daily's thumbnails: the setting "Pictures in the Daily" and the owner's Studio origin (its pictures load without a tap). Absent: no thumbnails. */
  photos?: PhotoSource;
  /** The setting "Digest time" ("HH:MM", the device's clock). */
  time: () => string;
  /** #364: the Story rules the Daily is viewed by ("v1" when unset). */
  storyRules?: () => "v1" | "v2";
  /** Change the settings the Daily menu owns (Digest time, Write automatically) and keep them. */
  set?: (patch: Partial<Pick<BlygSettings["digest"], "time" | "autoWrite" | "storyRules">>) => void;
  readList: () => Promise<{ posts: ReadingPost[]; mentions: InboundMention[]; savedAt: number; studioOrigin: string } | null>;
  /** The reader's Studio conversation, so the digest's Refresh is the feed's Refresh (app/readerRefresh.ts). Absent: Refresh only reads the saved list again. */
  reader?: DigestReader;
  /** The reader's mode (Feed or Digest), kept in the settings (ui/readerMode.ts). */
  mode: ModeStore;
  /** The reader's own mark-read path (`reading:state`), used by the digest's "Mark read" buttons. Absent: no buttons. */
  markRead?: (post: ReadingPost) => Promise<{ ok: boolean; message?: string }>;
  /** The reader's own reply path (the quick menu's Reply). Absent: no Reply there. */
  replyTo?: (post: ReadingPost) => Promise<void>;
  /** The ids of the owner's own items (the reader's list of them, asked at most once a session): the Daily marks posts that answer one of them (#423). Absent: no mark. */
  ownIds?: () => Promise<ReadonlySet<string>>;
  /** The reader's own mark-unread path (same permission): the digest's read symbol puts a mark back. */
  markUnread?: (post: ReadingPost) => Promise<{ ok: boolean; message?: string }>;
  /** The shelf (SH1): the quick menu's "Save for later". Absent: no such entry. */
  shelf?: ShelfFacade;
  /** Reads one revised post's change notes from the Studio (`importedNotes`); absent: corrections show no note. */
  notes?: NoteDeps["fetch"];
  /** The plugin's data.json (read fresh, written by read-modify-write only): the Daily's second sync transport. Absent: the digest folder only. */
  data?: DataIo;
  /** The optional AI layer. Absent: no AI. */
  ai?: { settings: () => BlygSettings["digest"]; keychain: Keychain; transport: RawTransport };
}

/** The fallback re-read of the synced files while the Daily is open (the events are the main way). */
export const SYNC_FALLBACK_MS = 30_000;

export function registerDigest(plugin: Plugin, deps: DigestDeps): void {
  const base = (): string => plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`;
  // The Daily's state is shared by every device through files in the plugin folder, each device writing only its own (src/digest/sync, docs/ARCHITECTURE.md).
  const adapter = plugin.app.vault.adapter;
  const fs: SyncFs = {
    list: async (dir) => ((await adapter.exists(dir)) ? (await adapter.list(dir)).files : []),
    read: (p) => adapter.read(p),
    write: (p, t) => adapter.write(p, t),
    mkdir: async (dir) => void ((await adapter.exists(dir)) || (await adapter.mkdir(dir))),
    remove: (p) => adapter.remove(p),
    stat: async (p) => {
      const st = await adapter.stat(p);
      return st ? { mtime: st.mtime, size: st.size } : null;
    },
  };
  // This device's own storage (never synced). Where it is not there the id lasts for the session only.
  const local = {
    load: (k: string): unknown => {
      try {
        return plugin.app.loadLocalStorage(k) as unknown;
      } catch {
        return null;
      }
    },
    save: (k: string, v: string | null): void => {
      try {
        plugin.app.saveLocalStorage(k, v);
      } catch {
        /* session only */
      }
    },
  };
  const meId = deviceId(local, (n) => crypto.getRandomValues(new Uint8Array(n)));
  const me = { id: meId, build: plugin.manifest.version };
  const readJson = async (p: string): Promise<unknown> => ((await adapter.exists(p)) ? (JSON.parse(await adapter.read(p)) as unknown) : null);
  const sync = new SyncedDigest(fs, normalizePath(`${base()}/digest`), me, () => Date.now(), {
    editions: () => readJson(normalizePath(`${base()}/digest-editions.json`)),
    history: () => readJson(normalizePath(`${base()}/digest-history.json`)),
    entries: async () => (await loadLocal()).entries,
  }, deps.data ? dataPort(deps.data) : undefined);
  setSyncCheck(async () => ({ devices: await sync.devicesSeen(), ownKeyBytes: sync.ownKeyBytes(), ownBuild: plugin.manifest.version }));
  const storePath = (): string => normalizePath(`${plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`}/digest-ai.json`);
  const loadLocal = async (): Promise<LlmStore> => {
    try {
      return (await adapter.exists(storePath())) ? parseStore(JSON.parse(await adapter.read(storePath())) as unknown) : emptyStore();
    } catch {
      return emptyStore();
    }
  };
  // Which version of each post this device has seen, and when it first saw it: dates the Daily's corrections. Local, never synced.
  const versionMap = new VersionMap({ read: () => readJson(normalizePath(`${base()}/digest-versions.json`)), write: (t) => adapter.write(normalizePath(`${base()}/digest-versions.json`), t) });
  // The posts of the last days this device has read (editionPosts.ts): the edition keeps its inputs when the saved list holds only the newest 200. One file per device, plugin storage only.
  const poolPath = (): string => normalizePath(`${base()}/digest-posts-${meId}.json`);
  const pool = new PostPool(deps.reader?.store?.pool ?? { read: () => readJson(poolPath()), write: (t) => adapter.write(poolPath(), t) }); // the one cache of the reader when the host has it (app/readerStore.ts)
  const editions = new Editions({
    read: async () => null, // the synced store replaces it; the old digest-editions.json is read once by the migration and stays where it is
    write: () => Promise.resolve(),
    sync: { load: () => sync.load(), save: (s, cov) => sync.save(s, cov), hold: (id) => sync.hold(id) },
    now: () => Date.now(),
    time: () => deps.time(),
  });
  const history = new History({ read: async () => null, write: () => Promise.resolve(), sync: { list: () => sync.history(), put: (r) => sync.putHistory(r) } });
  // The AI texts (and the sections cache) are content-keyed: what any device wrote is used by every device, so a text is paid for once (sync/aiWrite.ts).
  const shared = sharedStore(sync, editions, { load: loadLocal, save: (st) => adapter.write(storePath(), JSON.stringify(st)) });
  const loadStore = shared.load;
  const saveStore = shared.save;
  const notesPath = (): string => normalizePath(`${plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`}/digest-notes.json`);
  const changeNotes = deps.notes
    ? new ChangeNotes({ fetch: deps.notes, load: async () => ((await plugin.app.vault.adapter.exists(notesPath())) ? (JSON.parse(await plugin.app.vault.adapter.read(notesPath())) as unknown) : null), save: (t) => plugin.app.vault.adapter.write(notesPath(), t) })
    : null;
  const llmSettings = (): BlygSettings["digest"] => (ai ? ai.settings() : { useAi: false, endpoint: "", model: "", keySecretName: "", dailyTokenCeiling: 0, autoWrite: false, time: "07:00" });
  const ai = deps.ai;
  const llm: LlmDeps | null = ai
    ? {
        settings: () => ai.settings(),
        transport: ai.transport,
        getKey: () => {
          const name = ai.settings().keySecretName;
          return name !== "" && ai.keychain.available() ? ai.keychain.get(name) : null;
        },
        confirm: (estimate) => new Promise<boolean>((resolve) => new DigestConfirmModal(plugin.app, estimate, resolve).open()),
        askConsent: (hostName) => new Promise<boolean>((resolve) => new DigestConsentModal(plugin.app, hostName, resolve).open()),
        load: loadStore,
        save: saveStore,
        now: () => Date.now(),
      }
    : null;
  // #271: the open post's change note comes from the same cache as the Daily's ("" when the author gave none or it could not be read).
  setChangeNoteSource(changeNotes ? (p) => changeNotes.get(p) : null);
  // #412: the open post's "TL;DR" in the reader asks here: same settings, consent, tally and trail as the Daily; one post, on a tap, nothing kept.
  setTldrProvider(llm ? { enabled: () => ai?.settings().useAi === true, summarise: (post) => tldrOf(llm, post) } : null);
  // The settings toggle "Use an AI model" asks here before it turns on; the agreement is recorded for the endpoint's host (a different host asks again at the next run).
  setConsentGate(async () => {
    if (!llm) return false;
    const host = normaliseEndpoint(llm.settings().endpoint)?.host;
    if (!host) return false;
    const store = await loadStore();
    if (store.consent?.host === host) return true;
    if (!(await llm.askConsent(host, llm.settings().model.trim()))) return false;
    store.consent = { host, model: llm.settings().model.trim(), at: llm.now() };
    await llm.save(store);
    return true;
  });
  const host: DigestHost = {
    ...(llm
      ? {
          ai: {
            enabled: () => ai?.settings().useAi === true,
            cached: async (c) => {
              const rec = await editions.current();
              return cachedStories(withEditor(llm, editorIdFor(rec)), rec, c);
            },
            cachedSections: async (c, singles) => {
              const rec = await editions.current();
              return recordSections(rec, c, singles) ?? (await cachedSectionsOf(withEditor(llm, editorIdFor(rec)), c, singles));
            },
            autoOn: async () => {
              const s = llmSettings();
              const h = normaliseEndpoint(s.endpoint)?.host;
              return s.useAi && s.autoWrite && !!h && keyUsable(llm.getKey()) && (await loadStore()).consent?.host === h; // a device that cannot send does not try, so it cannot mark the edition
            },
            autoDue: async (c) => {
              const st = await loadStore();
              // Only a device that can send claims the edition's one automatic attempt (a keyless device would use it up for the others); the claim names this device.
              const canSend = keyUsable(llm.getKey());
              return editions.claimAuto((rec) => autoDue(llmSettings(), rec, st, c.length, canSend), meId);
            },
            write: (c, singles, opts) => writeShared({ llm, settings: llmSettings, editions, history, sync, now: () => Date.now(), voiceOf: (rec) => editorIdFor(rec), withVoice: withEditor }, c, singles, opts),
          },
        }
      : {}),
    history: () => history.list(),
    // The Daily's hamburger menu (ui/digestMenu.ts): Digest time and Write automatically live here; Show what the digest sent and the billing line need the AI layer.
    menu: {
      time: () => deps.time(),
      pickTime: (done) => new DigestTimeModal(plugin.app, deps.time(), (t) => (t !== null && t !== deps.time() && (deps.set?.({ time: t }), new Notice(`Digest time ${t}: it applies from the next edition. Today's edition stays as it is.`, 8000)), done())).open(),
      ...(deps.storyRules ? { storyRules: deps.storyRules } : {}),
      report: (page) => showReport(page),
      saveLinks: (page) => void saveEditionLinks(plugin.app, page), // #254: only on a tap of the menu row
      ...(llm ? { showSent: () => showSent(), monthCost: () => sync.monthCost(Date.now()) } : {}),
      settings: () => openPluginSettings(plugin.app, plugin.manifest.id, undefined, "Daily"), // Obsidian's own settings window, on this plugin's tab (app/pluginSettings.ts)
    },
    syncLines: async (id) => (await sync.refresh().catch(() => undefined), syncLines(sync.info(id), id)),
    // The Daily re-reads the synced files when the app comes to the front and on the vault's "raw" event (both below). While the Daily is open, a fallback every 30 s while it is visible
    // (a local list and stat of a few small files, no network) catches a changed file where neither event was reported.
    watchSync: (fn) => {
      const off = sync.onChange(fn);
      const t = window.setInterval(() => void (activeDocument.visibilityState === "visible" && sync.refresh().catch(() => undefined)), SYNC_FALLBACK_MS); // #481: the rows are on disk before the file says they cover the window
      // A first open that is still checking for the other devices: read data.json again every second, and draw once the bound has passed (the edition is then made here).
      let waiting = false;
      const h = window.setInterval(() => {
        const was = waiting;
        waiting = sync.holding();
        if (waiting) void sync.refresh().catch(() => undefined);
        else if (was) fn(); // the bound has passed: draw again, the edition is made here now
      }, 1000);
      return () => (off(), window.clearInterval(t), window.clearInterval(h));
    },
    loadList: async () => seedSaved(await deps.readList()),
    ...(deps.reader
      ? {
          refresh: createDigestRefresh(deps.reader, Date.now, (l, origin, at, coverage) => (noteDigestRead({ posts: l.posts, mentions: l.mentions, savedAt: at, studioOrigin: origin }), coverage && void pool.retain(l.posts).then(() => pool.setCoverage(coverage)).catch(() => undefined)), sessionSync, async (held) => {
            // The window the edition on the page covers: the current edition's, or the one the next open will make.
            const cur = await editions.current();
            const now = Date.now();
            const id = cur && nextCutoff(cur, deps.time()) > now ? cur.id : latestCutoff(now, deps.time());
            return { since: id - EDITION_MS, coverage: await pool.coverage(), retainedOnly: held ? (await pool.retain(held.posts)).retainedOnly : 0 };
          }),
        }
      : {}),
    ...(changeNotes ? { changeNote: (p: ReadingPost) => changeNotes.get(p) } : {}),
    ...(deps.markRead ? { markRead: deps.markRead } : {}),
    ...(deps.markUnread ? { markUnread: deps.markUnread } : {}),
    ...(deps.replyTo ? { replyTo: deps.replyTo } : {}),
    ...(deps.ownIds ? { ownIds: deps.ownIds } : {}),
    ...(deps.shelf ? { shelf: deps.shelf } : {}),
    edition: (posts) => editions.open(posts),
    versions: (posts) => versionMap.note(posts),
    retain: (posts) => pool.retain(posts),
    ...(deps.reader?.fetchMissing ? { fetchMissing: async (refs) => { const got = await deps.reader?.fetchMissing?.(refs); if (got?.posts.length) await pool.retain(got.posts).catch(() => undefined); return got ?? null; } } : {}), // phase 4: by id from the Studio; what arrives is kept in the reader's cache like any row
    coverage: () => pool.coverage(),
    font: () => deps.font(),
    ...(deps.photos ? { photos: deps.photos } : {}),
    showFeed: async (leaf) => void (await leaf.setViewState({ type: BLYG_READER_VIEW, active: true })),
    openPost: async (post, leaf, order, opts) => {
      // #479: a tap that cannot open the post says so (it used to do nothing, e.g. while a fetch was running); the Daily stays as it is and the fetch is not touched.
      const failed = (): void => void new Notice("Could not open that post just now. Try again in a moment; the fetch keeps running.", 8000);
      try {
        await leaf.setViewState({ type: BLYG_READER_VIEW, active: true });
        if (!(leaf.view instanceof BlygReaderView)) return failed();
        leaf.view.returnTo.set(() => void leaf.setViewState({ type: BLYG_DAILY_VIEW, active: true }));
        leaf.view.walk.set(order ?? null); // Next and Previous walk the Daily's order, top to bottom (one rule for a story's post and a single post alike)
        if (opts?.unreadOnly) leaf.view.walk.skipRead = true; // "Read N unread posts": turns on the persistent Unread only (kept by the walk's store)
        leaf.view.openPost(post, "digest");
      } catch {
        failed();
      }
    },
    openWeb: (url) => window.open(url, "_blank"),
  };
  const open = (): Promise<void> => showReaderMode(plugin.app, "digest"); // #448: always the Daily, also from the Feed (src/app/openReaderMode.ts)
  // A file of another device changed (the synced folder is raw: Obsidian reports it as a "raw" event): read again once it has been quiet for a moment.
  const dataPath = (): string => normalizePath(`${base()}/data.json`);
  let timer: number | null = null;
  const onRaw = (path: string): void => {
    if (path === dataPath() ? false : !sync.isStateFile(path) || sync.isOwnFile(path)) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => ((timer = null), void sync.refresh().catch(() => undefined)), 700);
  };
  plugin.registerEvent((plugin.app.vault as unknown as { on(name: "raw", cb: (p: string) => void): EventRef }).on("raw", onRaw));
  plugin.register(() => timer !== null && window.clearTimeout(timer));
  // Files carried in while the app was away (a phone in the pocket) are read when it comes back, if the "raw" event did not say.
  if (typeof activeDocument !== "undefined") plugin.registerDomEvent(activeDocument, "visibilitychange", () => activeDocument.visibilityState === "visible" && void sync.refresh().catch(() => undefined));
  // The reader's "In the digest: <section>" chip: asks the editions held (current, then the history) and opens the Daily in the reader's own leaf, scrolled to the section.
  setDigestChips({
    sectionOf: async (p) => {
      const cur = await editions.current();
      return placedSection(p.remoteId, cur?.id) ?? sectionOfPost(p.remoteId, cur, (await history.list()).editions);
    },
    open: (edition, section) => {
      requestJump(edition, section);
      const leaf = plugin.app.workspace.getActiveViewOfType(BlygReaderView)?.leaf ?? plugin.app.workspace.getLeavesOfType(BLYG_READER_VIEW)[0] ?? plugin.app.workspace.getLeaf("tab"); // the leaf the chip was tapped in (#218): with two Reader tabs the first one is not necessarily it
      void leaf.setViewState({ type: BLYG_DAILY_VIEW, active: true });
    },
  });
  plugin.registerView(BLYG_DAILY_VIEW, (leaf) => new BlygDailyView(leaf, host));
  useReaderMode(deps.mode, open);
  plugin.addCommand({ id: "open-daily", name: "Open Daily", callback: () => void open() });
  // The header has ONE update action (the refresh icon); the other actions stay reachable here.
  const dailyView = (): BlygDailyView | null => (plugin.app.workspace.getLeavesOfType(BLYG_DAILY_VIEW)[0]?.view as BlygDailyView | undefined) ?? null;
  plugin.addCommand({ id: "refresh-daily", name: "Refresh the digest", callback: () => void dailyView()?.refreshNow() });
  if (llm) {
    plugin.addCommand({ id: "write-digest", name: "Write the digest", callback: () => void dailyView()?.writeFromCommand(false) });
    plugin.addCommand({ id: "resort-digest", name: "Re-sort digest sections", callback: () => void dailyView()?.writeFromCommand(true) });
  }
  const showSent = (): void => void loadStore().then((st) => new TextModal(plugin.app, "What the digest sent", "Time, model, host, tokens and a rough cost for each run and, for the last three, an event log (what the model answered and what was made of it) and the text of the requests, kept on this device only. No key is kept here. Copy it to report a problem.", `Blyg ${plugin.manifest.version}\n\n${trailText(st)}`, (ok) => new Notice(ok ? "Copied." : "Copy is blocked here; the text is selected.")).open());
  // "Copy a report": what the page holds (from the view) and what only the host knows (the record as this device joined it, the devices seen, the runs without their bodies, the settings).
  const hostFacts = async (): Promise<HostFacts> => {
    const st = await loadStore();
    const rec = await editions.current().catch(() => null);
    const s = llmSettings();
    return {
      version: plugin.manifest.version,
      offsetMinutes: -new Date().getTimezoneOffset(),
      key: keyFactsOf(sync, MAX_KEY_BYTES, rec?.id ?? null),
      adopt: rec ? sync.adoptFacts(rec.id) : null,
      store: (await deps.reader?.store?.facts().catch(() => null)) ?? null,
      missing: deps.reader?.missingFacts?.() ?? null,
      deviceLines: checkLines(await sync.devicesSeen().catch(() => []), sync.ownKeyBytes(), plugin.manifest.version),
      settings: { useAi: s.useAi, autoWrite: s.autoWrite, time: s.time, model: s.model, host: normaliseEndpoint(s.endpoint)?.host ?? "" },
      consentAt: st.consent?.at ?? null,
      record: ((r) => (r && rec ? { ...r, usageBy: sync.usageDevices(rec.id) } : r))(recordFactsOf(rec)),
      runs: st.trail.map((t) => ({ at: t.at, status: t.status, model: t.model, stories: t.clusters, posts: t.postIds.length, ...(t.requests !== undefined ? { requests: t.requests } : {}), ...(t.tokens !== undefined ? { tokens: t.tokens } : {}), ...(t.cost !== undefined ? { cost: t.cost } : {}), ...(t.note ? { note: t.note } : {}) })),
    };
  };
  const showReport = (page: PageFacts): void =>
    void hostFacts().then((h) => new TextModal(plugin.app, "Digest report", "What the digest holds and shows, as text: counts, ids, section names, the model's headlines and the runs without their requests. No post text, no author names, no key. Copy it to report a problem.", digestReport(page, h, Date.now()), (ok) => new Notice(ok ? "Copied." : "Copy is blocked here; the text is selected.")).open());
  if (llm) plugin.addCommand({ id: "show-digest-sent", name: "Show what the digest sent", callback: showSent });
  plugin.addCommand({
    id: "clear-digest-requests",
    name: "Clear stored requests",
    callback: () =>
      void loadStore().then(async (st) => {
        clearBodies(st);
        await plugin.app.vault.adapter.write(storePath(), JSON.stringify(st));
        new Notice("The stored digest requests were removed.");
      }),
  });
  plugin.addRibbonIcon("newspaper", "Open Blyg Daily", () => void open());
}
