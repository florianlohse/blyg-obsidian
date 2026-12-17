// What the Daily says while the AI layer is on and today's AI text is not on the page yet. The plain list is never shown instead: the page says what it waits for.
// Pure: the view hands in the facts; the order below is the priority (what is happening now first, then what went wrong, then what only waiting can fix).
export interface AwaitFacts {
  /** A fetch of new posts is running. */
  fetching: boolean;
  /** An AI write is running. */
  writing: boolean;
  /** Not made yet because another device may still be delivering the edition. */
  checking: boolean;
  /** The last write's failure (never contains a key), or null. */
  failure: string | null;
  online: boolean;
  /** The AI layer may write by itself now: "Write the digest automatically" on and consent recorded. */
  autoOn: boolean;
}
export interface AwaitState {
  title: string;
  text: string;
  /** A spinner shows: something is running. */
  busy: boolean;
  /** The button's label (it starts the write, which shows its estimate and waits for Send), or null. */
  action: string | null;
}

export function awaitingState(f: AwaitFacts): AwaitState {
  if (f.fetching) return { title: "Fetching new posts…", text: "Today's AI digest is written once they are in.", busy: true, action: null };
  if (f.writing) return { title: "AI digest loading…", text: "Writing today's texts. This can take a minute.", busy: true, action: null };
  if (f.checking) return { title: "Waiting for sync", text: "Checking whether your other devices have already written today's digest.", busy: true, action: null };
  if (f.failure !== null) return { title: "The AI digest could not be written", text: `${f.failure} Nothing is shown until it works. Your posts are safe in the Feed.`, busy: false, action: "Try again" };
  if (!f.online) return { title: "You are offline", text: "The AI digest is written when you are back online. Refresh then.", busy: false, action: null };
  if (!f.autoOn) return { title: "Today's AI digest is not written yet", text: "Writing it by itself is off here, or the AI provider is not confirmed yet. Writing shows its cost first and waits for your Send.", busy: false, action: "Write the digest" };
  return { title: "Waiting for sync", text: "Today's AI digest has not arrived from your other devices yet. It appears here by itself, or you can write it on this device.", busy: true, action: "Write it on this device" };
}
