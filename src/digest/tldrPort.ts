// A one-slot bridge so the open post can offer "TL;DR" without the reader knowing the digest's AI wiring: src/digest/register.ts sets the provider, the reader asks.
// Same pattern as consentGate.ts. With no provider (the digest is off, or AI is not switched on) there is no button.
import type { ReadingPost } from "../studio/reading";
import type { TldrResult } from "./tldr";

export interface TldrProvider {
  /** Is the AI layer switched on (and so the button shown)? */
  enabled(): boolean;
  /** Summarise the post; asks for the one-time consent when there is none for the provider's host. */
  summarise(post: ReadingPost): Promise<TldrResult>;
}
let provider: TldrProvider | null = null;
export const setTldrProvider = (p: TldrProvider | null): void => {
  provider = p;
};
export const tldrProvider = (): TldrProvider | null => provider;
