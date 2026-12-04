// "Ask Studio to fetch" in an open post: the Studio fetches that blyg, then the post is looked for again a few times. Kept out of ReaderView.ts (its size is capped).
import type { ReadResult } from "./ReaderView";
import type { ReadingPost } from "../studio/reading";

export interface FetchHost {
  resyncBlyg(p: ReadingPost): Promise<ReadResult>;
  isImported(p: ReadingPost): Promise<boolean | null>;
}
export interface FetchScreen {
  /** A line in the reader's status row. */
  say(text: string): void;
  /** False once the reader is closed. */
  alive(): boolean;
  /** The Studio holds the post now. */
  fetched(): void;
}

const tried = new Set<string>();
const fetching = new Set<string>();
/** True while the reader is asking the Studio to fetch this post on its own: the "has not fetched" note waits for the answer. */
export const isFetching = (key: string): boolean => fetching.has(key);
/** For tests. */
export const forgetFetches = (): void => (tried.clear(), fetching.clear());

/**
 * A post the Studio does not hold (a 404 on its imported copy) is fetched on its own, ONCE per blyg per session: `ask` is the ordinary "Ask Studio to fetch" (one resync request, then a few
 * bounded looks for the post, no timer afterwards). The warning is drawn only when that failed; the button stays for another try. A second post of the same blyg asks nothing more by itself.
 * `done` draws the header again (the note shows then if the post is still missing).
 */
export async function fetchOnce(subscriptionId: string, key: string, ask: () => Promise<void>, done: () => void): Promise<void> {
  if (subscriptionId === "" || tried.has(subscriptionId)) return;
  tried.add(subscriptionId);
  fetching.add(key);
  done();
  try {
    await ask();
  } finally {
    fetching.delete(key);
    done();
  }
}

export async function askStudioToFetch(host: FetchHost, p: ReadingPost, screen: FetchScreen): Promise<void> {
  screen.say("Asking your Studio to fetch this blyg…");
  const done = await host.resyncBlyg(p);
  if (!done.ok) {
    screen.say(done.message);
    return;
  }
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => window.setTimeout(r, 2500));
    if (!screen.alive()) return;
    if ((await host.isImported(p)) === true) {
      screen.say("Your Studio has fetched this post.");
      screen.fetched();
      return;
    }
  }
  screen.say("The Studio has not fetched this post yet. Try again in a minute.");
}
