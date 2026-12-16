// The invariant checks of the digest report (docs: the stability spike's "report v2"). Pure: the same function the tests run and the phone runs in "Copy a report".
// Each check says ok, fail or n/a (an observation, or not computable) and a detail made of ids and counts only: never a post's text, an author's name or a key.
import type { HostFacts, ListFacts, PageFacts, RecordFacts } from "./report";
import { drawable } from "./checkWhy";

export type Verdict = "ok" | "fail" | "n/a";
export type CheckId = "I1-held" | "I1-cap" | "I1-lines" | "I2-writers" | "I4-vocab" | "I3-groups" | "I5-inputs" | "I6-sync" | "I7-catchall" | "I7-adopt" | "R-store" | "R-missing" | "I8-images" | "I9-photos" | "I10-rules" | "W-runs" | "W-key";
export interface CheckLine {
  id: CheckId;
  verdict: Verdict;
  detail: string;
}

/** The most sections a page may draw (the section vocabulary). */
export const MAX_SECTIONS = 7;
const SHOWN_IDS = 5;

const ids = (xs: readonly string[]): string => xs.slice(0, SHOWN_IDS).join(",") + (xs.length > SHOWN_IDS ? ",…" : "");
const withIds = (head: string, xs: readonly string[]): string => (xs.length ? `${head} ids=${ids(xs)}` : head);
const utc = (t: number): string => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")}Z`;
const line = (id: CheckId, verdict: Verdict, detail: string): CheckLine => ({ id, verdict, detail });

/** `page`: what the view drew; `record`: the edition as this device reads it; `list`: what this device holds; `host`: the runs. */
export function digestChecks(page: PageFacts, record: RecordFacts | null, list: ListFacts | null, host: HostFacts): CheckLine[] {
  const held = new Set(list?.ids ?? []);
  const drawn = new Map(page.stories.map((s) => [s.id, s]));
  const out: CheckLine[] = [];
  // A verdict read before any Refresh has answered on this page is read from the list this device had at start; say so.
  const noRefresh = page.refreshed ? "" : " refreshed=no";

  // I1: saved text stays visible. A recorded story with text and at least one held member must be drawn as a story, with its saved text.
  const withText = (record?.stories ?? []).filter((s) => s.textKey && s.posts.some((p) => held.has(p)));
  if (!record || !list) {
    out.push(line("I1-held", "n/a", record ? "no list on this device" : "no record"), line("I1-cap", "n/a", record ? "no list on this device" : "no record"));
  } else {
    const shown = withText.filter((s) => drawn.has(s.id));
    const plain = shown.filter((s) => !drawn.get(s.id)?.written).map((s) => s.id);
    out.push(line("I1-held", plain.length ? "fail" : "ok", withIds(`checked=${shown.length} bad=${plain.length}`, plain)));
    // Every recorded story with saved text that is not drawn, held here or not: the saved text is a loss on the page either way (held=: those with a member on this device).
    const beyondAll = (record.stories ?? []).filter((s) => s.textKey && !drawn.has(s.id));
    const beyond = beyondAll.map((s) => s.id);
    const heldBeyond = beyondAll.filter((s) => s.posts.some((p) => held.has(p))).length;
    out.push(line("I1-cap", beyond.length ? "fail" : "ok", withIds(`beyond=${beyond.length} held=${heldBeyond}`, beyond) + noRefresh));
  }
  if (!record || !list) out.push(line("I1-lines", "n/a", record ? "no list on this device" : "no record"));
  else {
    const drawnLines = new Set(page.drawnLines);
    const singles = new Set(record.singleIds);
    const can = drawable(page); // a post the page leaves out on purpose (outside the window, withdrawn, own) is not expected to be drawn
    const need = record.linedIds.filter((p) => singles.has(p) && held.has(p) && can(p));
    const missing = need.filter((p) => !drawnLines.has(p));
    out.push(line("I1-lines", missing.length ? "fail" : "ok", withIds(`checked=${need.length} missing=${missing.length}`, missing)));
  }

  // I2: paid text is never replaced because of absence. Tests cover one device; across devices, a key that arrives late lets a second device write and its text wins the join. An observation: the devices that paid on this edition.
  if (!record) out.push(line("I2-writers", "n/a", "no record"));
  else if (!record.usageBy) out.push(line("I2-writers", "n/a", "not known"));
  else {
    const who = record.usageBy.map((u) => u.device.slice(0, 4));
    out.push(line("I2-writers", "n/a", `devices=${who.length}${who.length ? ` ids=${who.join(",")}` : ""}${who.length > 1 ? " paid_twice=possible" : ""}`));
  }

  // I4: the section vocabulary. The names drawn come from the record's order, and there are at most seven.
  if (!page.sections || !record) out.push(line("I4-vocab", "n/a", page.sections ? "no record" : "plain page"));
  else {
    const order = new Set(record.order);
    const outside = page.sections.filter((s) => !order.has(s.name)).length;
    out.push(line("I4-vocab", outside > 0 || page.sections.length > MAX_SECTIONS ? "fail" : "ok", `drawn=${page.sections.length} limit=${MAX_SECTIONS} outside=${outside}`));
  }

  // I3: groups are an observation until the group increment: whole groups that are not drawn, and members this device does not hold.
  if (!record) out.push(line("I3-groups", "n/a", "no record"));
  else {
    const drawnGroups = new Set((page.sections ?? []).flatMap((s) => s.groupIds));
    const can = drawable(page);
    const heldGroups = record.groups.filter((g) => g.posts.every((p) => held.has(p)));
    const whole = heldGroups.filter((g) => g.posts.every(can));
    const undrawn = whole.filter((g) => !drawnGroups.has(g.id)).length;
    const lost = record.groups.reduce((n, g) => n + g.posts.filter((p) => !held.has(p)).length, 0);
    const cut = page.liveIds === undefined ? "" : ` cut_by_window=${heldGroups.length - whole.length}`; // a group the window cuts (a member is left out) shows as ordinary rows
    out.push(line("I3-groups", "n/a", `groups=${record.groups.length} all_held_not_drawn=${undrawn} members_not_held=${lost}${cut}`));
  }

  // I5: the inputs. Every recorded post is held, and the list reaches back to the edition's start.
  if (!record || !list) out.push(line("I5-inputs", "n/a", record ? "no list on this device" : "no record"));
  else {
    const recorded = new Set([...record.stories.flatMap((s) => s.posts), ...record.singleIds]);
    const missing = [...recorded].filter((p) => !held.has(p));
    const reach = list.oldestObservedAt === null ? "oldest_minus_since_h=none" : `oldest_minus_since_h=${Math.round(((list.oldestObservedAt - page.since) / 3600_000) * 10) / 10}`;
    out.push(line("I5-inputs", missing.length ? "fail" : "ok", `missing=${missing.length} first=${missing.slice(0, 3).join(",") || "-"} list=${list.count}/${list.cap} at_cap=${list.count >= list.cap && (list.oldestObservedAt === null || list.oldestObservedAt > page.since) ? "yes" : "no"} ${reach}${noRefresh}${missing.length ? ` coverage_is_walk_depth_not_these=${page.coverage ?? "none"}` : ""}`));
  }

  // I6: a change of another device seen after the read the last paint drew from was never drawn (a paint that finished after the change but read before it is stale).
  const { changeSeen, paintedFrom } = page.sync;
  const stale = changeSeen !== null && (paintedFrom === null || changeSeen > paintedFrom);
  out.push(line("I6-sync", stale ? "fail" : "ok", `change_seen=${changeSeen === null ? "none" : utc(changeSeen)} painted_from=${paintedFrom === null ? "none" : utc(paintedFrom)}`));

  // I7: the page has one catch-all heading at most (the sections called Other and the posts no section holds are drawn together, #328).
  if (page.catchAllHeadings === undefined) out.push(line("I7-catchall", "n/a", "not recorded"));
  else out.push(line("I7-catchall", page.catchAllHeadings > 1 ? "fail" : "ok", `headings=${page.catchAllHeadings}`));
  // I8: a post that is only pictures stays on the page as a post (labelled "Image post", never an empty line). An observation: how many there are.
  out.push(page.imageOnly ? line("I8-images", "n/a", `singles=${page.imageOnly.singles} in_stories=${page.imageOnly.inStories}`) : line("I8-images", "n/a", "not recorded"));

  // I9: the Daily's thumbnails (an observation): the setting in force, how many pictures were drawn to load as the page was drawn, and how many wait for a tap. So a report says what the page asked of other servers
  // ("loading" includes the owner's own Studio's pictures, which load in either mode).
  out.push(page.photos ? line("I9-photos", "n/a", `mode=${page.photos.mode} loading=${page.photos.loading} waiting=${page.photos.waiting}`) : line("I9-photos", "n/a", "not recorded"));

  // I7-adopt (reader sync phase 2): how the edition's grouping was decided between devices. An observation: blind registers (written before the writer had seen another device's edition) yield to informed ones and to the maker's.
  const ad = host.adopt;
  out.push(ad === undefined ? line("I7-adopt", "n/a", "not recorded") : ad === null ? line("I7-adopt", "n/a", "no record") : line("I7-adopt", "n/a", `devices=${ad.devices} maker=${ad.maker ? "this" : "other"} own_blind=${ad.blind} blind_yielded=${ad.yielded} texts_kept=${record ? record.stories.filter((s) => s.textKey).length : 0}`));

  // R-store (reader sync phase 3): the reader's one cache, counts only. An observation; `foreign_files` answers whether the vault's sync copies plugin files between devices.
  const rs = host.store;
  out.push(rs === undefined ? line("R-store", "n/a", "not recorded") : rs === null ? line("R-store", "n/a", "no cache on this device") : line("R-store", "n/a", `rows=${rs.rows} kb=${Math.round(rs.bytes / 1024)} oldest_day=${rs.oldestDay ?? "none"} foreign_files=${rs.foreign}${rs.migrated ? " migrated=yes" : ""}`));
  // R-missing (reader sync phase 4): posts the edition named that this device did not hold, at the last open: named, fetched by id, unresolved (and why). An observation: the number to watch is `unresolved`.
  const rm = host.missing;
  out.push(rm === undefined ? line("R-missing", "n/a", "not recorded") : rm === null ? line("R-missing", "n/a", "nothing named this session") : line("R-missing", "n/a", `named=${rm.named} fetched=${rm.fetched} unresolved=${rm.unresolved}${Object.entries(rm.why).map(([w, n]) => ` ${w}=${n}`).join("")} requests=${rm.requests}`));

  // I10 (#364): under the v2 Story rules every story drawn has earned it by explicit links; under v1 nothing is claimed.
  const sr = page.storyRules;
  out.push(!sr ? line("I10-rules", "n/a", "not recorded") : sr.rules === "v1" ? line("I10-rules", "n/a", "rules=v1") : line("I10-rules", sr.unearned ? "fail" : "ok", `rules=v2 stories=${page.stories.length} unearned=${sr.unearned}`));

  // W: the runs since the edition was made (an observation).
  const since = record ? host.runs.filter((r) => r.at >= record.createdAt) : [];
  out.push(line("W-runs", "n/a", `since_edition=${since.length} requests=${since.reduce((n, r) => n + (r.requests ?? 0), 0)} story_runs=${since.filter((r) => r.stories > 0).length}`));

  // W-key: this device's key in the settings file against its cap; above 90% the thinning of old editions is near.
  const { bytes, cap } = host.key;
  // No key while an edition exists (and this device wrote to it, over a transport that can carry it) is a failure: the newest edition is then not on the second transport (the key is too big for its cap, or was never written).
  if (bytes === null) {
    const { transport = true, due = true } = host.key;
    if (!record) out.push(line("W-key", "n/a", "no key written"));
    else if (!transport) out.push(line("W-key", "n/a", "no settings-file transport"));
    else if (!due) out.push(line("W-key", "n/a", "this device wrote nothing of its own to this edition"));
    else out.push(line("W-key", "fail", "edition exists, no key written"));
  }
  else {
    const behind = host.key.behind === true; // an older key stays on disk when the edition no longer fits: its size looks fine, its content is stale
    // The newest edition is what the key is for: older editions in a key written by an earlier build are thinned away on their own, so they do not count (when the sizes are known).
    const newest = [...(host.key.carries ?? [])].sort((a, b) => b.id - a.id)[0]?.bytes;
    const judged = newest ?? bytes;
    const extra = newest === undefined ? "" : ` newest_bytes=${newest} newest_pct=${Math.floor((newest / cap) * 100)}`;
    const trim = host.key.trim ?? null; // the key gave this much up to fit; only the marker (no story, no text) is a failure
    out.push(line("W-key", behind || trim === "marker" || judged > cap * 0.9 ? "fail" : "ok", `bytes=${bytes} cap=${cap} used_pct=${Math.floor((bytes / cap) * 100)}${extra}${trim ? ` trim=${trim}` : ""}${behind ? " behind=yes" : ""}`));
  }
  return out;
}
