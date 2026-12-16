// How the reader reaches "Send to note" without knowing the passages feature: registerPassages (app/passageEntry.ts) hands over a sender while the feature is on, the reader's
// post bar asks for it. No sender (feature off): no button. The sender takes the open post and the selected passage ("" = the whole post).
import type { ReadingPost } from "../studio/reading";

export type WholePostSender = (post: ReadingPost, selection?: string) => void;
let sender: WholePostSender | null = null;

export const setWholePostSender = (next: WholePostSender | null): void => void (sender = next);
export const wholePostSender = (): WholePostSender | null => sender;
