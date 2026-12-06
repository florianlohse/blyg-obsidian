// How the reader reaches "Send to note" without knowing the passages feature: registerPassages (app/passageEntry.ts) hands over a sender while the feature is on, the reader's
// post bar asks for it. No sender (feature off): no button. The sender takes the whole open post; a selection is sent by the dock as before.
import type { ReadingPost } from "../studio/reading";

export type WholePostSender = (post: ReadingPost) => void;
let sender: WholePostSender | null = null;

export const setWholePostSender = (next: WholePostSender | null): void => void (sender = next);
export const wholePostSender = (): WholePostSender | null => sender;
