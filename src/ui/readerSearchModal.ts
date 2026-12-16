// #261: the Reader's "Search posts" window. One field; the Studio's search is asked a moment after typing stops; a tap on a row opens that post in the Reader.
// Drawing only: what is asked and how a hit becomes a post is src/app/readerSearchLookup.ts.
import { Notice, SuggestModal, type App } from "obsidian";
import type { PostHit, PostSearchHost } from "../app/readerSearchLookup";
import type { ReadingPost } from "../studio/reading";

const DEBOUNCE_MS = 300;

export function openPostSearch(app: App, host: PostSearchHost, held: () => readonly ReadingPost[], open: (p: ReadingPost) => void): void {
  class PostSearch extends SuggestModal<PostHit> {
    private latest = 0;
    override async getSuggestions(query: string): Promise<PostHit[]> {
      const ticket = ++this.latest;
      this.emptyStateText = query.trim().length < 2 ? "Type two letters or more to search the posts you follow." : "No post found.";
      await new Promise<void>((r) => window.setTimeout(r, DEBOUNCE_MS));
      if (ticket !== this.latest) return [];
      const found = await host.searchPosts(query);
      if (ticket !== this.latest) return [];
      if (!found.ok) {
        this.emptyStateText = found.message;
        return [];
      }
      return found.hits;
    }
    override renderSuggestion(hit: PostHit, el: HTMLElement): void {
      el.createDiv({ text: hit.title.length > 140 ? `${hit.title.slice(0, 139)}…` : hit.title });
      el.createEl("small", { text: hit.detail });
    }
    override onChooseSuggestion(hit: PostHit): void {
      void host.postOfHit(hit, held()).then((p) => (p ? open(p) : void new Notice("That post is no longer in your Studio.", 6000)));
    }
  }
  const m = new PostSearch(app);
  m.setPlaceholder("Search the posts you follow");
  m.open();
}
