// A report of what the Daily knows and shows, to copy and paste when something looks wrong ("Copy a report" in the Daily's menu). Pure: facts in, plain text out.
// What it holds: counts, ids, section names, the model's own headlines for the stories on the page, the runs without their request bodies, the devices seen and the settings
// that decide what is written. What it never holds: a key, a post's text, an author's name, a request body (those are in "Show what the digest sent").
// The point is to compare three things that must agree: the edition's record (what every device agreed), what this device holds (its list), and what the page drew.

import { digestChecks } from "./checks";
import { checkWhy, leftOutOf } from "./checkWhy";
import type { KeyFacts } from "./keyFacts";
import { undrawnStories } from "./reportFacts";

/** One story as the page drew it. `held`: its posts this device holds; `heldIds`: their ids. */
export interface ReportStory {
  id: string;
  held: number;
  heldIds: readonly string[];
  /** Posts that joined after the saved text was written, still unread or not. */
  fresh: number;
  /** The text drawn is the model's (a saved text), not the plain fallback. */
  written: boolean;
  /** The model's headline when `written`, else "". */
  headline: string;
  section: string;
}

export interface ReportSection {
  name: string;
  /** The ids of the groups drawn in this section. */
  groupIds: readonly string[];
  stories: number;
  singles: number;
  withLine: number;
  groups: number;
}

/** What this device holds: the saved list, as counts and ids (no post text). */
export interface ListFacts {
  ids: readonly string[];
  count: number;
  /** The most posts the saved list keeps. */
  cap: number;
  /** The oldest `observedAt` in the list, and when the list was saved (null: unknown). */
  oldestObservedAt: number | null;
  savedAt: number | null;
  /** About how many bytes the saved list takes. */
  bytes: number;
}

/** Facts about the posts of the edition's window, for the open findings. `backlog`: per blyg (a short hash of its subscription id), the posts created more than two days before the window's start. */
export interface PostFacts {
  inWindow: number;
  v1: number;
  v2: number;
  more: number;
  read: number;
  /** Posts with a version above 1 whose `created` is older than the window's start. */
  revisedOlderThanSince: number;
  backlog: ReadonlyArray<{ blyg: string; older: number }>;
  /** Posts of the window by the UTC day of their `created`, for the last four days ending on the window's last day (oldest first); those created before the first of them; with no `created`; and those whose `created` is after their `observedAt`. */
  createdDays: ReadonlyArray<{ day: string; n: number }>;
  createdOlder: number;
  createdMissing: number;
  createdAfterObserved: number;
  /** The window's posts per blyg (a short hash of its subscription id), sorted by hash. */
  perBlyg: ReadonlyArray<{ blyg: string; n: number }>;
  /** The most posts one blyg created within one hour, and within one day, anywhere in the window ("none", 0: no post has a `created`). */
  burst: { hour: { blyg: string; n: number }; day: { blyg: string; n: number } };
  /** Posts read at an earlier version than they now have (`readVersion` not null and below `version`), and posts at version 2 or more that were never read. */
  correctionCandidates: number;
  unreadV2Plus: number;
  /** Posts to catch up on (src/digest/catchUp.ts: written before the window, arrived in it, unread) per blyg hash; absent or empty: none. Only for an edition with the creation-date rule. */
  catchUp?: ReadonlyArray<{ blyg: string; n: number }>;
  /** How far `observedAt` is after `created`, in four buckets, for posts at version 1 and at version 2 or more (does `observedAt` move with versions?). */
  gaps: { v1: GapBuckets; v2plus: GapBuckets };
}

/** Counts of posts by the gap between `created` and `observedAt`: under an hour, under a day, under two days, two days or more. */
export interface GapBuckets {
  lt1h: number;
  lt1d: number;
  lt2d: number;
  ge2d: number;
}

/** What the view holds. */
export interface PageFacts {
  /** Posts in the list this page was made from (null: no list yet), and whether a Refresh has answered on this page. */
  listPosts: number | null;
  refreshed: boolean;
  since: number;
  until: number;
  postCount: number;
  /** Posts the page marked "new" (not drawn before this view's last read). */
  added: number;
  stories: readonly ReportStory[];
  /** Single posts (the Mixed bag and the sections together). */
  singles: number;
  letters: number;
  corrections: number;
  retractions: number;
  sections: readonly ReportSection[] | null;
  checking: boolean;
  viewingEarlier: boolean;
  aiOn: boolean;
  list: ListFacts | null;
  /** Posts of the page that only this device's file holds (not in the saved list), and what the last walk down to the window's start found. Absent in an older fixture. */
  retainedOnly?: number;
  coverage?: "complete" | "incomplete" | "none";
  /** How many catch-all headings ("Other posts" and its older names) the page drew: at most one (#328). Absent in an older fixture. */
  catchAllHeadings?: number;
  /** Posts of the page that are only pictures (#352): single rows and story members; each is drawn and counted like any post, labelled "Image post". Absent in an older fixture. */
  imageOnly?: { singles: number; inStories: number };
  /** #364: the Story rules the page was drawn by, and how many of its stories do not earn Story status under the v2 rule (always 0 under v2 itself: a check). Absent in an older fixture. */
  storyRules?: { rules: "v1" | "v2"; unearned: number };
  /** The Daily's thumbnails on this page (hub image plan, 2026-12-05): the setting, how many were drawn to load and how many wait for a tap. Absent: the host draws none, or an older fixture. */
  photos?: { mode: string; loading: number; waiting: number };
  /** The ids of the single posts whose line (the model's) is drawn. */
  drawnLines: readonly string[];
  /** Where each post was drawn (`section:<name>`, `group:<id>`, `mixed`, `story:<id>`), for the "why" of a failing check (src/digest/checkWhy.ts). Absent in an older fixture. */
  drawnWhere?: Readonly<Record<string, string>>;
  /** The ids of the held posts the page counts for the edition's window (src/digest/daily.ts `livePosts`), and why it leaves out each other held post (`own`, `no-subscription`, `withdrawn`, `before-window`, `after-window`). Absent in an older fixture: every held post counts. */
  liveIds?: readonly string[];
  notLive?: Readonly<Record<string, string>>;
  /** When the view last saw a change of another device, when it last painted, and when the read began that the last paint drew from (null: never). A change seen after `paintedFrom` is not on the page. */
  sync: { changeSeen: number | null; painted: number | null; paintedFrom: number | null };
  posts: PostFacts;
}

export interface RecordStory {
  id: string;
  posts: readonly string[];
  textKey?: string;
  textPosts?: readonly string[];
  section?: string;
}

/** The edition's record as this device reads it (every device's files joined). */
export interface RecordFacts {
  id: number;
  createdAt: number;
  stories: readonly RecordStory[];
  singles: number;
  /** Singles with a section, and with a line, in the record. */
  singlesSectioned: number;
  singlesLined: number;
  /** The ids of the single posts, and of those with a line. */
  singleIds: readonly string[];
  linedIds: readonly string[];
  groups: ReadonlyArray<{ id: string; posts: readonly string[] }>;
  /** The section and the group the record gives a single post (post id to name / group id). Absent in an older fixture. */
  sectionOf?: Readonly<Record<string, string>>;
  groupOf?: Readonly<Record<string, string>>;
  order: readonly string[];
  auto?: string;
  /** The device that made the automatic attempt (its id; the report shows four characters). Absent: not known (a claim of an older build). */
  autoBy?: string;
  editor?: string;
  usage?: { tokens: number; cost: number | null };
  /** The devices that paid for runs on this edition (each device's own usage register); absent: not known. */
  usageBy?: ReadonlyArray<{ device: string; tokens: number }>;
}

export interface RunFacts {
  at: number;
  status: string;
  model: string;
  stories: number;
  posts: number;
  requests?: number;
  tokens?: number;
  cost?: number | null;
  note?: string;
}

/** What only the host knows. */
export interface HostFacts {
  version: string;
  /** The device's offset from UTC in minutes (east is positive); every time in the report is UTC. */
  offsetMinutes: number;
  /** This device's key in the settings file: its size (null: none written) and the cap. */
  key: KeyFacts;
  /** What the blind-register rule did for the current edition on this device (sync/state.ts `blindFacts`). Absent: not recorded. */
  /** The reader's one cache (app/readerStore.ts `StoreFacts`): rows, size, oldest day, files of other devices. Absent: not recorded; null: no cache on this device. */
  store?: { rows: number; bytes: number; oldestDay: string | null; foreign: number; migrated: boolean } | null;
  /** Posts the edition named and this device did not hold, at the last open (app/readerMissing.ts `MissingFacts`): named, fetched, unresolved and why. Absent: not recorded; null: nothing was named this session. */
  missing?: { named: number; fetched: number; unresolved: number; why: Partial<Record<string, number>>; requests: number } | null;
  adopt?: { yielded: number; blind: number; maker: boolean; devices: number } | null;
  deviceLines: readonly string[];
  settings: { useAi: boolean; autoWrite: boolean; time: string; model: string; host: string };
  consentAt: number | null;
  record: RecordFacts | null;
  runs: readonly RunFacts[];
}

const when = (t: number): string => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")}Z`;
const yes = (b: boolean): string => (b ? "yes" : "no");
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const short = (k: string): string => (k.length > 14 ? `${k.slice(0, 12)}…` : k);

/** The report text. `now`: the clock, for the header. */
export function digestReport(page: PageFacts, host: HostFacts, now: number): string {
  const rec = host.record;
  const recById = new Map((rec?.stories ?? []).map((s) => [s.id, s]));
  const out: string[] = [];
  const off = host.offsetMinutes;
  out.push(`Blyg digest report · build ${host.version} · ${when(now)} · times are UTC, this device is UTC${off < 0 ? "-" : "+"}${String(Math.floor(Math.abs(off) / 60)).padStart(2, "0")}:${String(Math.abs(off) % 60).padStart(2, "0")}`);
  out.push(`AI layer ${yes(host.settings.useAi)} · automatic writing ${yes(host.settings.autoWrite)} · model ${host.settings.model || "(none)"} · host ${host.settings.host || "(none)"} · digest time ${host.settings.time} · consent ${host.consentAt === null ? "none" : `recorded ${when(host.consentAt)}`}`);
  out.push("");

  out.push("Page");
  out.push(`  window ${when(page.since)} to ${when(page.until)} · list on this device: ${page.listPosts === null ? "none" : plural(page.listPosts, "post", "posts")} · a Refresh has answered on this page: ${yes(page.refreshed)}`);
  out.push(`  posts on the page ${page.postCount} · marked new ${page.added} · stories ${page.stories.length} · single posts ${page.singles} · letters ${page.letters} · corrections ${page.corrections} · retractions ${page.retractions}`);
  out.push(`  checking for other devices: ${yes(page.checking)} · earlier edition shown: ${yes(page.viewingEarlier)} · AI layer on the page: ${yes(page.aiOn)}`);
  out.push(`  sections: ${page.sections === null ? "none (plain page)" : page.sections.map((s) => `${s.name} (${plural(s.stories, "story", "stories")}, ${plural(s.singles, "single", "singles")}, ${s.withLine} with a line, ${plural(s.groups, "group", "groups")})`).join("; ")}`);
  out.push("");

  out.push(`Stories on the page (${page.stories.length}), in page order`);
  page.stories.forEach((s, i) => {
    const r = recById.get(s.id);
    const held = new Set(s.heldIds);
    const missing = r ? r.posts.filter((p) => !held.has(p)) : [];
    const text = r?.textKey ? `text yes (from ${r.textPosts?.length ?? "?"} posts, key ${short(r.textKey)})` : "text no";
    out.push(`  ${i + 1}. ${s.id} · held ${s.held}${r ? ` of ${r.posts.length} recorded` : " (not in the record)"} · missing ${missing.length}${missing.length ? ` (${missing.join(", ")})` : ""} · new since the text ${s.fresh} · ${text} · drawn as ${s.written ? "the saved text" : "the plain fallback"} · section ${s.section || "(none)"}`);
    if (s.headline) out.push(`     headline: "${s.headline}"`);
  });
  const onPage = new Set(page.stories.map((s) => s.id));
  const absent = (rec?.stories ?? []).filter((s) => !onPage.has(s.id));
  if (absent.length > 0) out.push(`  In the record but not on the page (${absent.length}): ${absent.map((s) => `${s.id} (${s.posts.length} recorded${s.textKey ? ", has text" : ""})`).join("; ")}`);
  out.push("");

  out.push("Edition record, as this device reads it");
  if (!rec) out.push("  none");
  else {
    out.push(`  edition ${when(rec.id)} (id ${rec.id}) · made ${when(rec.createdAt)} · stories ${rec.stories.length} (${rec.stories.filter((s) => s.textKey).length} with text) · single posts ${rec.singles} (${rec.singlesSectioned} with a section, ${rec.singlesLined} with a line)`);
    out.push(`  section order: ${rec.order.length ? rec.order.join(" | ") : "(none)"} · automatic attempt${rec.autoBy ? ` by ${rec.autoBy.slice(0, 4)}` : ""}: ${rec.auto === undefined ? "not tried" : rec.auto || "tried"} · voice: ${rec.editor ?? "plain"} · usage: ${rec.usage ? `${rec.usage.tokens} tokens, ${rec.usage.cost === null ? "cost unknown" : `about $${rec.usage.cost.toFixed(4)}`}` : "none"}`);
  }
  out.push("");

  const undrawn = rec ? undrawnStories(rec.stories, new Set(page.stories.map((s) => s.id)), new Set(page.list?.ids ?? [])) : null;
  const checks = digestChecks(page, rec, page.list, host);
  out.push("Checks (ok, fail, or n/a for an observation; ids and counts only)");
  for (const c of checks) out.push(`  ${c.id}: ${c.verdict}${c.detail ? ` · ${c.detail}` : ""}`);
  out.push("");
  const leftOut = leftOutOf(page, rec);
  if (leftOut.length > 0) {
    out.push("Recorded posts the page leaves out (observation)");
    for (const l of leftOut.slice(0, 8)) out.push(`  ${l.id}: ${l.reason} record_section=${l.section} record_group=${l.group}`);
    if (leftOut.length > 8) out.push(`  … and ${leftOut.length - 8} more`);
    out.push("");
  }
  const why = checkWhy(page, rec);
  if (why.length > 0) {
    out.push("Why the failing checks fail (ids and sections only)");
    for (const w of why) out.push(`  ${w}`);
    out.push("");
  }

  const q = page.posts;
  const gap = (g: GapBuckets): string => `<1h ${g.lt1h} · <1d ${g.lt1d} · <2d ${g.lt2d} · 2d or more ${g.ge2d}`;
  out.push("Where the window's posts come from (counts only)");
  out.push(`  created per day (UTC): ${q.createdDays.map((d) => `${d.day} ${d.n}`).join(" · ")} · older ${q.createdOlder} · no created date ${q.createdMissing} · created after observed ${q.createdAfterObserved}`);
  out.push(`  per blyg: ${q.perBlyg.length ? q.perBlyg.map((b) => `${b.blyg} ${b.n}`).join(" · ") : "none"}`);
  out.push(`  largest burst by one blyg: ${q.burst.hour.n} in one hour (${q.burst.hour.blyg}) · ${q.burst.day.n} in one day (${q.burst.day.blyg})`);
  out.push(`  recorded stories not drawn: ${undrawn ? `${undrawn.noMemberHeld} with no member held, ${undrawn.someMemberHeld} with some member held` : "no record"}`);
  out.push(`  versions: ${q.correctionCandidates} read at an earlier version · ${q.unreadV2Plus} unread at version 2 or more`);
  out.push(`  observed minus created, version 1: ${gap(q.gaps.v1)} · version 2 or more: ${gap(q.gaps.v2plus)}`);
  out.push("");

  out.push("Devices");
  out.push(...(host.deviceLines.length ? host.deviceLines.map((l) => `  ${l}`) : ["  none seen"]));
  out.push("");

  out.push(`Runs on this device, newest first (request bodies are in "Show what the digest sent")`);
  if (host.runs.length === 0) out.push("  none");
  for (const r of host.runs) out.push(`  ${when(r.at)} · ${r.status} · ${r.model} · ${plural(r.stories, "story", "stories")}, ${plural(r.posts, "post", "posts")}${r.requests ? `, ${plural(r.requests, "request", "requests")}` : ""}${r.tokens === undefined ? "" : `, ${r.tokens} tokens`}${r.cost === undefined || r.cost === null ? "" : `, about $${r.cost.toFixed(4)}`}${r.note ? ` · ${r.note}` : ""}`);
  out.push("");

  out.push("Machine block (the same state gives the same lines; diff two reports line by line)");
  const p = page.posts;
  const facts: Array<[string, string | number]> = [
    ["build", host.version],
    ["window_start", when(page.since)],
    ["window_end", when(page.until)],
    ["list_posts", page.list?.count ?? "none"],
    ["list_cap", page.list?.cap ?? "none"],
    ["list_bytes", page.list?.bytes ?? "none"],
    ["list_saved", page.list?.savedAt ? when(page.list.savedAt) : "none"],
    ["list_oldest", page.list?.oldestObservedAt ? when(page.list.oldestObservedAt) : "none"],
    ["key_bytes", host.key.bytes ?? "none"],
    ["key_cap", host.key.cap],
    ["key_editions", host.key.carries?.length ? host.key.carries.length : "none"],
    ...(host.key.carries?.length ? [["key_carries", host.key.carries.map((c) => `${when(c.id)} registers=${c.registers}`).join(", ")] as [string, string]] : []),
    ["key_newest_bytes", [...(host.key.carries ?? [])].sort((a, b) => b.id - a.id)[0]?.bytes ?? "none"],
    ["key_trim", host.key.trim ?? "none"],
    ["key_behind", yes(host.key.behind === true)],
    ["key_has_current", yes(host.record !== null && (host.key.carries ?? []).some((c) => c.id === host.record?.id))],
    ["posts_in_window", p.inWindow],
    ["versions_v1", p.v1],
    ["versions_v2", p.v2],
    ["versions_more", p.more],
    ["versions_read", p.read],
    ["versions_revised_older_than_since", p.revisedOlderThanSince],
    ...p.backlog.map((b): [string, number] => [`backlog_${b.blyg}`, b.older]),
    ["catch_up", (p.catchUp ?? []).reduce((n, c) => n + c.n, 0)],
    ...(p.catchUp ?? []).map((c): [string, number] => [`catch_up_${c.blyg}`, c.n]),
    ...p.createdDays.map((d): [string, number] => [`created_day_${d.day}`, d.n]),
    ["created_older", p.createdOlder],
    ["created_missing", p.createdMissing],
    ["created_after_observed", p.createdAfterObserved],
    ...p.perBlyg.map((b): [string, number] => [`window_blyg_${b.blyg}`, b.n]),
    ["burst_hour_max", `${p.burst.hour.n} blyg=${p.burst.hour.blyg}`],
    ["burst_day_max", `${p.burst.day.n} blyg=${p.burst.day.blyg}`],
    ["correction_candidates", p.correctionCandidates],
    ["unread_v2_plus", p.unreadV2Plus],
    ["observed_gap_v1", `lt1h=${p.gaps.v1.lt1h} lt1d=${p.gaps.v1.lt1d} lt2d=${p.gaps.v1.lt2d} ge2d=${p.gaps.v1.ge2d}`],
    ["observed_gap_v2plus", `lt1h=${p.gaps.v2plus.lt1h} lt1d=${p.gaps.v2plus.lt1d} lt2d=${p.gaps.v2plus.lt2d} ge2d=${p.gaps.v2plus.ge2d}`],
    ["retained_only", page.retainedOnly ?? 0],
    ["coverage", page.coverage ?? "none"],
    ["page_stories", page.stories.length],
    ["record_stories", rec?.stories.length ?? "none"],
    ["record_singles", rec?.singles ?? "none"],
    ["record_undrawn_no_member_held", undrawn?.noMemberHeld ?? "none"],
    ["record_undrawn_some_member_held", undrawn?.someMemberHeld ?? "none"],
  ];
  const byReason = new Map<string, number>();
  for (const l of leftOut) byReason.set(l.reason, (byReason.get(l.reason) ?? 0) + 1);
  facts.push(["record_left_out", leftOut.length], ...[...byReason].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([r, n]): [string, number] => [`record_left_out_${r}`, n]));
  const kw = host.key.write;
  if (kw) facts.push(["key_write_line", `key_disk_at=${kw.diskAt === null ? "none" : when(kw.diskAt)} state_at=${kw.stateAt === null ? "none" : when(kw.stateAt)} last_key_write=${kw.last ?? "none"}${kw.at === null ? "" : ` @${when(kw.at)}`}`]);
  for (const [k, v] of facts) out.push(k.startsWith("observed_gap_") ? `facts: ${k} ${v}` : k === "key_write_line" ? `facts: ${v}` : `facts: ${k}=${v}`);
  for (const c of checks) out.push(`check ${c.id} ${c.verdict} ${c.detail}`);
  for (const w of why) out.push(`why ${w}`);
  return out.join("\n");
}
