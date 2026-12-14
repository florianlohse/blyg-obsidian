// The reader's two doors to following a blyg (HK7): a small "Sources" link in the feed's header (opens the list of followed blygs), and, on a post of a blyg the
// Studio does not read, one muted line that says so with a "Follow" link. Drawing only; the steps are in app/followFlow.ts.
import type { ReadingPost } from "../studio/reading";
import type { ConnectionReport } from "../github/connection";
import { followText, type FollowOutcome } from "../app/followFlow";

/** What the reader asks of the plugin for following. `ReaderHost` extends this. */
export interface FollowHost {
  /** Open "Blygs I follow" (with an address already typed in, when one is given). */
  openFollowed(prefill?: string): void;
  /** Open this plugin's tab of Obsidian's settings, scrolled to the group with this heading when one is given (the feed menu's "Advanced feed settings"). Absent: no such entry. */
  openSettings?(heading?: string): void;
  /** Test the saved Studio settings (the first-run card's "Check connection"). Absent: no such button. */
  checkConnection?(): Promise<ConnectionReport>;
  /** Follow the blyg at this address (a plain blyg at once; anything else is said to need the full screen). */
  followBlyg(origin: string): Promise<FollowOutcome>;
  /** The id of the subscription that reads this blyg's post now (a peek); null when none or unknown. Used once after a follow (ui/readerHeld.ts). */
  subscriptionOf?(origin: string, remoteId: string): Promise<string | null>;
}

/** A post of a blyg this Studio does not read (a mention's post, a quoted source, an address that was opened): not your own, and no subscription holds it. */
export const isUnfollowedPost = (p: Pick<ReadingPost, "own" | "subscriptionId" | "origin">): boolean => p.own !== true && p.subscriptionId === "" && p.origin !== null && p.origin !== "";

/** What the reader says of Reply on a post of an unfollowed blyg (the Reply button's hint, and the line under it while text is selected). */
export const unfollowedReplyTitle = followText.replyTitleUnfollowed;
export const selectionNotQuoted = followText.selectionNotQuoted;

/** The end of the feed header's status row: the plugin version. ("Sources" is a row of the header's menu, ui/readerMenu.ts, and opens the same list.) */
export function drawFollowedButton(parent: HTMLElement, version: string): void {
  const end = parent.createDiv({ cls: "blyg-reader-statusend" });
  end.createSpan({ cls: "blyg-reader-version", text: `v${version}`, attr: { title: "Version of the Blyg plugin on this device" } });
}

/** Under an open post of an unfollowed blyg: one small muted line that says what that means, with a "Follow" link at its end. Nothing for any other post. */
export function drawFollowNote(parent: HTMLElement, p: ReadingPost, host: FollowHost, onFollowed?: () => void): HTMLElement | null {
  if (!isUnfollowedPost(p) || p.origin === null) return null;
  const origin = p.origin;
  const note = parent.createDiv({ cls: "blyg-reader-follownote", attr: { title: followText.replyTitleUnfollowed } });
  const text = note.createSpan({ cls: "blyg-reader-followtext", text: followText.unfollowedNote });
  const button = note.createEl("button", { cls: "blyg-linkbtn", text: followText.followButton, attr: { "aria-label": followText.followButtonLabel, title: "Ask your Studio to follow this blyg" } });
  button.addEventListener("click", () => {
    button.disabled = true;
    void host.followBlyg(origin).then((out) => {
      switch (out.kind) {
        case "followed":
          text.setText(followText.followingRow);
          button.remove();
          onFollowed?.();
          return;
        case "already":
          text.setText(followText.already);
          button.remove();
          onFollowed?.();
          return;
        case "modal":
          button.disabled = false;
          host.openFollowed(out.url);
          return;
        case "problem":
          text.setText(out.message);
          button.disabled = false;
      }
    });
  });
  return note;
}
