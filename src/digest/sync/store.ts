// The synced Daily store (DG16): reads every device's files of `digest/`, joins them (state.ts), and writes only THIS device's files. It hands the rest of the Daily the
// same shapes it always had (an EditionStore, PastEdition records, the AI text cache), so the edition rules, stories and sections are unchanged. Plugin storage only.
import { EDITIONS_KEPT, parseEditions, pruneEditions, type EditionRec, type EditionStore } from "../edition";
import { parseHistory, trimHistory, type PastEdition } from "../history";
import { hashText, parseStore, type LlmStore } from "../llm";
import { localDay } from "../budget";
import { MAX_KEY_BYTES, boundCost, buildPayload, keyOf, readKeys, type CostRegister, type TrimStep } from "./dataKey";
import type { DataPort } from "./dataPort";
import { FILE_RE, LOCK_TTL_MS, applyChange, blindFacts, emptyState, fileName, joinAll, lockOf, parseState, projectEdition, projectHistory, setReg, storyIdFor, usageByDevice, usedOnDay, type EdState, type Lock } from "./state";

export interface SyncFs {
  /** The file paths in the folder (not recursive); [] when it does not exist. */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  mkdir(dir: string): Promise<void>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<{ mtime: number; size: number } | null>;
}

/** What the old per-device files held; read once, never deleted. */
export interface LegacyPorts {
  editions: () => Promise<unknown>;
  history: () => Promise<unknown>;
  /** The AI texts this device has (migrated with the story that points to a key). */
  entries?: () => Promise<LlmStore["entries"]>;
}

export interface SharedCache {
  entries: LlmStore["entries"];
  sections: LlmStore["sections"];
}

export interface DeviceSeen {
  device: string;
  /** The newest edition cutoff (ms) in the device's files; null: it has written none yet. */
  newestEdition: number | null;
  /** When its newest file was modified on this device (the file system's time); null: no file. */
  modified: number | null;
  mine: boolean;
  /** Where its editions were found: its key in the settings file (data.json), its files in the digest folder, or both. */
  via: Array<"settings" | "folder">;
  /** For a key in the settings file: when this device first read this version of it from disk, and when it last read the file at all (null: not seen there). Tells a late Sync from a missed read. */
  firstRead: number | null;
  lastRead: number | null;
  /** The plugin build the device's key in the settings file says it was written by; null: not known (no key seen, or a key of an older build). */
  build: string | null;
}

export interface SyncInfo {
  /** The creator of the edition: the device that made it, its name and when. null: no edition. */
  made: { device: string; at: number; mine: boolean } | null;
  /** Other devices whose files carry this edition. */
  others: number;
  /** Files of other devices that are there but cannot be read yet (still arriving). */
  waiting: boolean;
}

interface Snapshot {
  joined: Map<number, EdState>;
  editions: EditionStore;
  devices: Map<string, { ids: Set<number> }>;
  unreadable: number;
}

/** What the last key write did: written (`ok`), already what the file holds (`same`), data.json could not be read or the write was refused, or even the newest edition alone is over the cap. */
export type KeyWriteResult = "ok" | "same" | "unreadable" | "error" | "over-cap";
const atOf = (key: unknown): number | null => (typeof key === "object" && key !== null && typeof (key as { at?: unknown }).at === "number" ? (key as { at: number }).at : null);
const isJson = (p: string): boolean => p.endsWith(".json") && FILE_RE.test(p.slice(p.lastIndexOf("/") + 1));

export class SyncedDigest {
  /** This device's own states, in memory: the truth for its own file (a failed write is retried at the next change). */
  private own = new Map<number, EdState>();
  private parsed = new Map<string, { sig: string; mtime: number; state: EdState | null }>();
  private snap: Snapshot | null = null;
  /** The editions as the code was given them by `load()`: what `save()` measures its changes against. */
  private loaded: EditionStore = { v: 1, editions: [] };
  private migrated = false;
  /** What the other devices' keys in data.json held at the last read (and this device's own, read back): joined with the folder files. */
  private dataStates: EdState[] = [];
  private keyInfo = new Map<string, { at: number; bytes: number; ids: number[]; registers: number[]; sizes: number[]; build: string | null }>();
  /** Per device, the version (`at`) of its key last read and when this device first read that version; and when data.json was last read successfully. */
  private keySeen = new Map<string, { at: number; first: number }>();
  private dataReadAt: number | null = null;
  /** The cost registers (dollars per local day) of every device as last read from data.json; null for a device whose register cannot be read. This device's own is `ownCost`, kept in memory. */
  private costs = new Map<string, CostRegister | null>();
  private ownCost: CostRegister = {};
  /** True when data.json could not be read at the last refresh: what the other devices wrote there is then unknown (fail closed for the shared ceiling). */
  private dataFailed = false;
  /** The size of this device's own key as last written or read back, in bytes. */
  private ownBytes: number | null = null;
  private readonly listeners = new Set<() => void>();
  constructor(
    private readonly fs: SyncFs,
    private readonly dir: string,
    private readonly me: { id: string; /** The plugin's version, written into this device's key. */ build?: string },
    private readonly now: () => number,
    private readonly legacy?: LegacyPorts,
    /** The second transport: this device's key in data.json and the other devices' keys. Absent: the folder only. */
    private readonly data?: DataPort,
    /** The most bytes this device's key may hold (tests use a small one). */
    private readonly keyCap: number = MAX_KEY_BYTES,
  ) {}

  /** Called when a refresh read something different from before (a file of another device changed). */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** True for a path that belongs to a state file of THIS device (its own writes must not trigger a redraw). */
  isOwnFile(path: string): boolean {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return FILE_RE.test(name) && name.includes(`.${this.me.id}.`);
  }
  isStateFile(path: string): boolean {
    return path.startsWith(`${this.dir}/`) && isJson(path);
  }

  /** True when the last read could not list the folder (not "empty": an error): what the files hold is then unknown. */
  private listFailed = false;
  private async read(): Promise<EdState[]> {
    this.listFailed = false;
    const names = (await this.fs.list(this.dir).catch(() => ((this.listFailed = true), []))).filter(isJson);
    const live = new Set(names);
    for (const k of [...this.parsed.keys()]) if (!live.has(k)) this.parsed.delete(k);
    const out: EdState[] = [];
    await Promise.all(
      names.map(async (p) => {
        const st = await this.fs.stat(p).catch(() => null);
        const sig = st ? `${st.mtime}:${st.size}` : "?";
        const hit = this.parsed.get(p);
        if (hit && hit.sig === sig && st) return void (hit.state && out.push(hit.state));
        const mtime = st?.mtime ?? 0;
        let state: EdState | null = null;
        try {
          state = parseState(await this.fs.read(p));
        } catch {
          state = null;
        }
        this.parsed.set(p, { sig, mtime, state });
        if (state) out.push(state);
      }),
    );
    await this.readData();
    out.push(...this.dataStates);
    return out;
  }

  /** The other devices' keys (and this device's own, read back) from data.json, read from DISK now, not from what the plugin loaded at start. */
  private async readData(): Promise<void> {
    if (!this.data) return;
    const disk = await this.data.read();
    this.dataFailed = disk === null;
    if (disk === null) return; // unknown: what was last read stays in use
    const keys = readKeys(disk);
    const now = this.now();
    this.dataReadAt = now;
    for (const k of keys) if (this.keySeen.get(k.device)?.at !== k.at) this.keySeen.set(k.device, { at: k.at, first: now });
    this.dataStates = keys.flatMap((k) => k.states);
    this.keyInfo = new Map(keys.map((k) => [k.device, { at: k.at, bytes: k.bytes, ids: k.states.map((s) => s.id), registers: k.states.map((s) => Object.keys(s.regs).length), sizes: k.editionBytes, build: k.build }]));
    this.costs = new Map(keys.map((k) => [k.device, k.cost]));
    this.keyDiskAt = this.keyInfo.get(this.me.id)?.at ?? this.keyDiskAt;
    const mine = this.costs.get(this.me.id);
    if (mine) for (const [d, n] of Object.entries(mine)) this.ownCost[d] = Math.max(this.ownCost[d] ?? 0, n); // what was written is never lost to a read that is older than the last addition
    this.ownBytes = this.keyInfo.get(this.me.id)?.bytes ?? null;
  }

  /** This device's own key, written when it differs from what is on disk (so a failed write is tried again at the next read, and an unchanged key is not rewritten). */
  /** True when the last attempt found this device's current states too big for the cap, so the key on disk (if any) is older than they are. */
  private keyBehind = false;
  /** How far the last key written had to be trimmed (null: not at all, or none written yet). */
  private keyTrim: TrimStep | null = null;
  private keyWrite: Promise<void> | null = null;
  private keyAgain = false;
  /** What the last key write did, and when (the report's `last_key_write`); null: none tried yet. */
  private keyLast: { last: KeyWriteResult; at: number } | null = null;
  /** The `at` of this device's own key as last read back from data.json (null: never read). */
  private keyDiskAt: number | null = null;
  private writeKey(): Promise<void> {
    if (!this.data) return Promise.resolve();
    if (this.keyWrite) return ((this.keyAgain = true), this.keyWrite); // a change made while a write runs is written right after it
    const data = this.data;
    const once = async (): Promise<KeyWriteResult> => {
      const built = buildPayload([...this.own.values()], this.me.id, this.ownCost, this.keyCap, this.me.build);
      if (!built) return ((this.keyBehind = this.own.size > 0), (this.keyTrim = null), "over-cap"); // even the newest edition alone is over the cap: an older key stays on disk, and the report says so
      const disk = await data.read();
      if (!disk) return "unreadable"; // damaged or mid-write: not written now
      const have = disk[keyOf(this.me.id)];
      this.keyDiskAt = atOf(have) ?? this.keyDiskAt;
      this.keyBehind = false;
      this.keyTrim = built.trim;
      if (have !== undefined && JSON.stringify(have) === JSON.stringify(built.payload)) return "same";
      try {
        await data.writeOwn(keyOf(this.me.id), built.payload);
      } catch {
        return "error";
      }
      this.ownBytes = built.bytes;
      this.keyDiskAt = atOf((await data.read())?.[keyOf(this.me.id)]) ?? this.keyDiskAt; // read back, not assumed
      return "ok";
    };
    const run = async (): Promise<void> => {
      try {
        do {
          this.keyAgain = false;
          const r = await once().catch((): KeyWriteResult => "error");
          this.keyLast = { last: r, at: this.now() };
        } while (this.keyAgain);
      } finally {
        this.keyWrite = null; // in the same tick as the last check: a call that comes after it starts a write of its own
      }
    };
    return (this.keyWrite = run());
  }

  /** What the report says about the last key write: the key on disk (as read back) against the newest state of this device, and what the last attempt did. */
  keyWriteFacts(): { diskAt: number | null; stateAt: number | null; last: KeyWriteResult | null; at: number | null } {
    const ats = [...this.own.values()].map((s) => s.at);
    return { diskAt: this.keyDiskAt, stateAt: ats.length ? Math.max(...ats) : null, last: this.keyLast?.last ?? null, at: this.keyLast?.at ?? null };
  }

  /** This device's id (the one its files and key are named by). */
  deviceId(): string {
    return this.me.id;
  }

  /** The size of this device's own key in data.json (bytes); null: none written yet or no settings-file transport. */
  ownKeyBytes(): number | null {
    return this.ownBytes;
  }

  /** The editions this device's own key carries as last read back from data.json, with the number of registers each holds; null: no key. */
  ownKeyCarries(): Array<{ id: number; registers: number; bytes: number }> | null {
    const k = this.keyInfo.get(this.me.id);
    return k ? k.ids.map((id, i) => ({ id, registers: k.registers[i] ?? 0, bytes: k.sizes[i] ?? 0 })) : null;
  }
  /** The step the key was trimmed to at the last attempt (src/digest/sync/dataKey.ts `TRIM_STEPS`), null: whole. */
  ownKeyTrim(): TrimStep | null {
    return this.keyTrim;
  }
  /** True when the current states did not fit the cap at the last attempt: the key on disk is older than they are. */
  ownKeyBehind(): boolean {
    return this.keyBehind;
  }
  /** The devices that paid for AI runs on this edition, and what each paid in tokens (from the synced `usage/<device>` registers). */
  usageDevices(id: number): Array<{ device: string; tokens: number }> {
    return usageByDevice(this.snapshot.joined.get(id));
  }
  /** True when the settings-file transport exists (a key can be written at all). */
  hasKeyTransport(): boolean {
    return this.data !== null && this.data !== undefined;
  }
  /** What the blind-register rule did for edition `id` on this device (report line `I7-adopt`); null: no state for it. */
  adoptFacts(id: number): { yielded: number; blind: number; maker: boolean; devices: number } | null {
    const states = [...this.parsedStates(), ...this.own.values()].filter((s) => s.id === id);
    if (states.length === 0) return null;
    return { ...blindFacts(states, this.me.id), devices: new Set(states.map((s) => s.device)).size };
  }
  /** True when this device holds states of its own for the edition (so its key has something to carry). */
  ownHolds(id: number): boolean {
    return this.own.has(id);
  }

  private build(files: readonly EdState[]): Snapshot {
    const all = [...files, ...this.own.values()];
    const joined = joinAll(all);
    const devices = new Map<string, { ids: Set<number> }>();
    for (const s of all) {
      const d = devices.get(s.device) ?? devices.set(s.device, { ids: new Set() }).get(s.device);
      d?.ids.add(s.id);
    }
    const recs: EditionRec[] = [];
    for (const j of joined.values()) {
      const r = projectEdition(j);
      if (r) recs.push(r);
    }
    const unreadable = [...this.parsed.entries()].filter(([p, v]) => v.state === null && !this.isOwnFile(p)).length;
    return { joined, editions: pruneEditions({ v: 1, editions: recs }), devices, unreadable };
  }

  /** Read every device's files and join them. The first call also migrates this device's old files (never deleting them). */
  async refresh(): Promise<void> {
    const before = this.snap ? this.fingerprint(this.snap) : "";
    const files = await this.read();
    for (const s of files) {
      if (s.device !== this.me.id) continue;
      const mine = this.own.get(s.id);
      const j = mine ? joinAll([mine, s]).get(s.id) : s;
      if (j) this.own.set(s.id, { ...j, device: this.me.id, label: "" });
    }
    if (!this.migrated) {
      this.migrated = true;
      await this.migrate().catch(() => undefined);
    }
    this.snap = this.build(files);
    if (before !== "" && before !== this.fingerprint(this.snap)) this.listeners.forEach((f) => f());
    await this.writeKey();
  }
  private fingerprint(s: Snapshot): string {
    return hashText(JSON.stringify([[...s.joined.values()].map((j) => [j.id, j.clock, j.posts, j.created, j.regs]), s.unreadable])); // by content: a file that changed a value without raising a counter is still seen
  }
  private get snapshot(): Snapshot {
    return this.snap ?? { joined: new Map(), editions: { v: 1, editions: [] }, devices: new Map(), unreadable: 0 };
  }

  private counter(): number {
    let c = 0;
    for (const j of this.snapshot.joined.values()) c = Math.max(c, j.clock);
    return c + 1;
  }
  private stateFor(id: number): EdState {
    let s = this.own.get(id);
    if (!s) this.own.set(id, (s = emptyState(id, this.me.id, "", this.now())));
    return s;
  }
  private async persist(s: EdState): Promise<void> {
    s.at = this.now();
    try {
      await this.fs.mkdir(this.dir).catch(() => undefined);
      await this.fs.write(`${this.dir}/${fileName(s.id, this.me.id)}`, JSON.stringify(s));
    } catch {
      /* kept in memory; written with the next change */
    }
    await this.writeKey();
  }

  /** The editions of all devices, joined (reads the files first). */
  async load(): Promise<EditionStore> {
    await this.refresh();
    this.loaded = this.snapshot.editions;
    return structuredClone(this.loaded); // the caller changes what it gets; `loaded` stays what the changes are measured against
  }

  /** Save what the code changed: only the facts that differ from what `load()` returned become registers of this device's own files. `coverage`: the post ids the change was made from; a clear or replacement for another post is not written (sync/state.ts `applyChange`). */
  async save(next: EditionStore, coverage?: ReadonlySet<string>): Promise<void> {
    const base = new Map(this.loaded.editions.map((e) => [e.id, e]));
    const counter = this.counter();
    const touched: EdState[] = [];
    for (const e of next.editions) {
      const s = this.stateFor(e.id);
      const blind = ![...this.snapshot.devices].some(([d, v]) => d !== this.me.id && v.ids.has(e.id)); // no foreign state for this edition has been seen: what is written is blind (D2)
      if (applyChange(s, base.get(e.id) ?? null, e, counter, localDay(this.now()), coverage, blind)) touched.push(s);
    }
    for (const s of touched) await this.persist(s);
    this.snap = this.build([...this.parsedStates()]);
    this.loaded = this.snapshot.editions;
    await this.prune();
  }
  private parsedStates(): EdState[] {
    return [...this.parsed.values()].flatMap((v) => (v.state ? [v.state] : [])).concat(this.dataStates);
  }

  /** Own files of editions older than the kept ones are removed (never another device's file). */
  private async prune(): Promise<void> {
    const ids = [...this.snapshot.joined.keys()].sort((a, b) => b - a).slice(0, EDITIONS_KEPT);
    const keep = new Set(ids);
    for (const [id] of [...this.own]) {
      if (keep.has(id) || ids.length < EDITIONS_KEPT) continue;
      this.own.delete(id);
      await this.fs.remove(`${this.dir}/${fileName(id, this.me.id)}`).catch(() => undefined);
    }
  }

  // ---- the day switcher
  async history(): Promise<{ editions: PastEdition[]; capped: boolean }> {
    await this.refresh();
    const list = [...this.snapshot.joined.values()].flatMap((j) => projectHistory(j) ?? []);
    const t = trimHistory({ v: 1, editions: list });
    return { editions: [...t.editions].reverse(), capped: t.capped === true };
  }
  async putHistory(rec: PastEdition): Promise<void> {
    const s = this.stateFor(rec.id);
    if (setReg(s, "hist", rec, this.counter())) await this.persist(s);
    this.snap = this.build(this.parsedStates());
  }

  // ---- the AI texts (cache): content-keyed, so every device can use what any device wrote
  async cache(): Promise<SharedCache> {
    await this.refresh();
    return this.cacheOf(this.snapshot);
  }
  private cacheOf(snap: Snapshot): SharedCache {
    const entries: LlmStore["entries"] = {};
    const sections: LlmStore["sections"] = {};
    for (const j of snap.joined.values()) {
      const part: Record<string, unknown> = { entries: {}, sections: {} };
      for (const [k, r] of Object.entries(j.regs)) {
        if (k.startsWith("ai/")) (part.entries as Record<string, unknown>)[k.slice(3)] = r.v;
        else if (k.startsWith("sx/")) (part.sections as Record<string, unknown>)[k.slice(3)] = r.v;
      }
      const st = parseStore(part);
      for (const [k, v] of Object.entries(st.entries)) if (!entries[k] || entries[k].at < v.at) entries[k] = v;
      for (const [k, v] of Object.entries(st.sections)) if (!sections[k] || sections[k].at < v.at) sections[k] = v;
    }
    return { entries, sections };
  }
  /** Keep texts this device wrote (keys the shared cache does not have yet) in the files of this edition. */
  async publish(editionId: number, entries: LlmStore["entries"], sections: LlmStore["sections"]): Promise<void> {
    if (!this.snapshot.joined.has(editionId) && !this.own.has(editionId)) return;
    const have = this.cacheOf(this.snapshot);
    const s = this.stateFor(editionId);
    const c = this.counter();
    let changed = false;
    for (const [k, v] of Object.entries(entries)) if (!have.entries[k]) changed = setReg(s, `ai/${k}`, v, c) || changed;
    for (const [k, v] of Object.entries(sections)) if (!have.sections[k]) changed = setReg(s, `sx/${k}`, v, c) || changed;
    if (changed) await this.persist(s);
    this.snap = this.build(this.parsedStates());
  }

  // ---- "writing by <device> since <time>"
  lock(editionId: number): Lock | null {
    return lockOf(this.snapshot.joined.get(editionId), this.me.id, this.now());
  }
  async setLock(editionId: number, on: boolean): Promise<void> {
    const s = this.stateFor(editionId);
    if (setReg(s, "lock", { device: this.me.id, label: "", since: this.now(), done: !on }, this.counter())) await this.persist(s);
    this.snap = this.build(this.parsedStates());
  }

  // ---- the shared daily token ceiling: what all devices used today, from the usage registers of the synced files
  /** True when another device's files are known (so a second device may be writing too). */
  knowsOthers(): boolean {
    return [...this.snapshot.devices.keys()].some((d) => d !== this.me.id);
  }
  /** Add the estimated cost of one AI write (dollars) to this device's register for the local day of `now`; the register is kept in this device's own key (bounded, numbers only). */
  async addCost(now: number, dollars: number): Promise<void> {
    if (!(dollars > 0) || !Number.isFinite(dollars)) return;
    const day = localDay(now);
    this.ownCost = boundCost({ ...this.ownCost, [day]: (this.ownCost[day] ?? 0) + dollars });
    await this.writeKey();
  }

  /**
   * The estimated cost of the AI writes of the local calendar month of `now`, all devices summed (each device's register in its own key). null: it cannot be read (no settings-file
   * transport, data.json unreadable, or a register that does not parse): the caller shows nothing rather than a wrong figure. Devices on an older version keep no register and add nothing.
   */
  async monthCost(now: number): Promise<number | null> {
    if (!this.data) return null;
    try {
      await this.refresh();
    } catch {
      return null;
    }
    if (this.dataFailed) return null;
    const month = localDay(now).slice(0, 7);
    let sum = 0;
    for (const [device, reg] of this.costs) {
      if (reg === null) return null;
      for (const [d, n] of Object.entries(device === this.me.id ? this.ownCost : reg)) if (d.startsWith(month)) sum += n;
    }
    if (!this.costs.has(this.me.id)) for (const [d, n] of Object.entries(this.ownCost)) if (d.startsWith(month)) sum += n;
    return Math.round(sum * 1e6) / 1e6;
  }

  /**
   * The tokens used on the local day of `now` by every device (the sum of the per-device usage in the synced editions), read fresh. null: it cannot be read (the folder cannot be
   * listed, or a file of another device is still arriving and may hold usage): the caller refuses (fail closed). `mine` is this device's own part, `others` the rest.
   */
  async usedToday(now: number): Promise<{ total: number; mine: number; others: number } | null> {
    try {
      await this.refresh();
    } catch {
      return null;
    }
    if (this.listFailed || this.dataFailed || this.snapshot.unreadable > 0) return null;
    let mine = 0;
    let others = 0;
    for (const [d, t] of usedOnDay(this.snapshot.joined.values(), localDay(now))) d === this.me.id ? (mine += t) : (others += t);
    return { total: mine + others, mine, others };
  }

  /**
   * The "Sync check": the devices whose files this device can see (reads the folder fresh, local only). Per device: its name, the newest edition cutoff in its files, when its newest
   * file was modified here, and whether it is this device. This device is always listed (its own files, or none yet).
   */
  async devicesSeen(): Promise<DeviceSeen[]> {
    await this.refresh().catch(() => undefined);
    const by = new Map<string, DeviceSeen>();
    const at = (device: string, id: number | null, modified: number | null, via: "settings" | "folder"): void => {
      const cur = by.get(device);
      const reads = via === "settings" ? { firstRead: this.keySeen.get(device)?.first ?? null, lastRead: this.dataReadAt } : { firstRead: null, lastRead: null };
      if (!cur) return void by.set(device, { device, newestEdition: id, modified, mine: device === this.me.id, via: [via], ...reads, build: via === "settings" ? (this.keyInfo.get(device)?.build ?? null) : null });
      if (via === "settings") Object.assign(cur, reads, { build: this.keyInfo.get(device)?.build ?? null });
      cur.newestEdition = id === null ? cur.newestEdition : Math.max(cur.newestEdition ?? 0, id);
      cur.modified = modified === null ? cur.modified : Math.max(cur.modified ?? 0, modified);
      if (!cur.via.includes(via)) cur.via.push(via);
    };
    for (const v of this.parsed.values()) if (v.state) at(v.state.device, v.state.id, v.mtime, "folder");
    for (const [device, k] of this.keyInfo) at(device, k.ids.length > 0 ? Math.max(...k.ids) : null, k.at || null, "settings");
    if (!by.has(this.me.id)) by.set(this.me.id, { device: this.me.id, newestEdition: null, modified: null, mine: true, via: [], firstRead: null, lastRead: null, build: null });
    return [...by.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || (b.modified ?? 0) - (a.modified ?? 0));
  }

  /** What the masthead line says: who made the edition, how many other devices carry it, and whether a file is still arriving. */
  info(editionId: number | null): SyncInfo {
    const snap = this.snapshot;
    const j = editionId === null ? undefined : snap.joined.get(editionId);
    const others = [...snap.devices.entries()].filter(([d, v]) => d !== this.me.id && editionId !== null && v.ids.has(editionId)).length;
    return { made: j?.created ? { device: j.created.d, at: j.created.at, mine: j.created.d === this.me.id } : null, others, waiting: snap.unreadable > 0 };
  }

  // ---- the first open of a cutoff on a device that may not have been reached by Sync yet
  /** How long a first open waits for another device's edition (bounded: after it the device makes its own). */
  static readonly HOLD_MS = 8_000;
  private held: { id: number; since: number } | null = null;
  /**
   * True while the edition `id` must NOT be made here yet: no device has it, and another device may still be delivering it (one is known, or this device has never made an edition,
   * or data.json cannot be read). Bounded by HOLD_MS from the first ask; fails open after it. A device alone with its history, and a build without the data.json transport, is never held.
   */
  hold(id: number): boolean {
    const clear = (): boolean => ((this.held = null), false);
    if (!this.data || this.own.has(id)) return clear();
    for (const [d, v] of this.snapshot.devices) if (d !== this.me.id && v.ids.has(id)) return clear(); // adopted: the foreign edition is there
    if (!(this.dataFailed || this.knowsOthers() || this.own.size === 0)) return clear();
    if (!this.held || this.held.id !== id) this.held = { id, since: this.now() };
    return this.now() - this.held.since < SyncedDigest.HOLD_MS;
  }
  /** True while a first open is waiting (the Daily re-reads every second until this turns false). */
  holding(): boolean {
    return this.held !== null && this.now() - this.held.since < SyncedDigest.HOLD_MS;
  }

  // ---- migration of this device's old files (read once; the old files stay)
  private async migrate(): Promise<void> {
    if (!this.legacy) return;
    const eds = parseEditions(await this.legacy.editions().catch(() => null)).editions;
    const texts = eds.length > 0 ? await (this.legacy.entries?.() ?? Promise.resolve({})).catch(() => ({})) : {};
    for (const e of eds) {
      if (this.own.has(e.id)) continue;
      const s = this.stateFor(e.id);
      const byId = new Map<string, string>();
      const rec: EditionRec = { ...e, stories: e.stories.flatMap((st) => {
        const oldest = [...st.posts].sort((a, b) => (e.seen[a] ?? 0) - (e.seen[b] ?? 0) || (a < b ? -1 : 1))[0];
        if (oldest === undefined) return [];
        byId.set(st.id, storyIdFor(oldest));
        return [{ ...st, id: storyIdFor(oldest) }];
      }) };
      applyChange(s, null, rec, 1);
      for (const st of rec.stories) {
        const x = st.textKey ? (texts as LlmStore["entries"])[st.textKey] : undefined;
        if (st.textKey && x) setReg(s, `ai/${st.textKey}`, x, 1);
      }
      await this.persist(s);
    }
    const hist = parseHistory(await this.legacy.history().catch(() => null)).editions;
    for (const h of hist) {
      if (this.parsedStates().some((x) => x.id === h.id && x.regs.hist) || this.own.get(h.id)?.regs.hist) continue;
      const s = this.stateFor(h.id);
      if (setReg(s, "hist", h, 1)) await this.persist(s);
    }
  }
}

export { LOCK_TTL_MS };
