// The file behind the picker's recent list (src/studio/recentPicks.ts): ids only, in the plugin's own folder, written a moment after the last view. Main.ts only wires it.
import type { StudioPick } from "./picker";
import { emptySearchPicks, noteViewed, parseRecent, rankPicks, recentFileOf, type ViewedRef } from "./recentPicks";
import type { ReadingPost } from "./reading";

export interface RecentFiles {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
}

export class RecentViews {
  private refs: ViewedRef[] | null = null;
  private timer: number | null = null;

  /** `origin`: the Studio in use (null when none is set up); `warn`: where a failed write is said. */
  constructor(private readonly files: RecentFiles, private readonly path: () => string, private readonly origin: () => string | null, private readonly warn: (line: string) => void) {}

  private async load(): Promise<ViewedRef[]> {
    if (this.refs) return this.refs;
    let refs: ViewedRef[] = [];
    try {
      const origin = this.origin();
      if (origin !== null && (await this.files.exists(this.path()))) refs = parseRecent(JSON.parse(await this.files.read(this.path())) as unknown, origin);
    } catch {
      refs = [];
    }
    this.refs ??= refs;
    return this.refs;
  }

  /** A post was opened in the Reader (Feed or Daily): it goes first; the file is written once, a moment later. */
  async viewed(post: ReadingPost): Promise<void> {
    this.refs = noteViewed(await this.load(), post);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      const origin = this.origin();
      if (origin === null || !this.refs) return;
      void this.files.write(this.path(), JSON.stringify(recentFileOf(this.refs, origin))).catch((err: unknown) => this.warn(`recent views not written: ${err instanceof Error ? err.message : String(err)}`));
    }, 2000);
  }

  /** The two hooks of the picker window: the list for an empty search, and the order for typed words. `posts`: what the reader's cache holds. */
  pickerHooks(own: StudioPick[], selfId: unknown, posts: () => Promise<readonly ReadingPost[]>): { emptyPicks(): Promise<StudioPick[]>; rank(picks: StudioPick[], query: string): StudioPick[] } {
    return {
      emptyPicks: async () => emptySearchPicks({ recent: await this.load(), posts: await posts(), own: own.filter((p) => p.id !== selfId), max: 40 }),
      rank: (picks, query) => rankPicks(picks, query, this.refs ?? []),
    };
  }
}
