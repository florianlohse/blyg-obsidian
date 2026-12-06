// #316: the quiet "send to note" button of the reader's post bar.
import { afterEach, describe, expect, it } from "vitest";
import { setWholePostSender } from "../src/app/passageBridge";
import { drawSendToNote } from "../src/ui/readerExtras";
import type { ReadingPost } from "../src/studio/reading";

const post = (over: Partial<ReadingPost> = {}): ReadingPost => ({ subscriptionId: "s1", subscriptionTitle: "Blyg", origin: "https://b.example", remoteId: "a1", kind: "fragment", withdrawn: false, version: 1, ...over } as ReadingPost);
const draw = (p: ReadingPost): { drawn: Array<{ text: string; opts: unknown }>; tap: () => void } => {
  const drawn: Array<{ text: string; opts: unknown; run: () => void }> = [];
  drawSendToNote({} as HTMLElement, p, (_row, text, run, opts) => (drawn.push({ text, opts, run }), {} as HTMLButtonElement));
  return { drawn, tap: () => drawn[0]?.run() };
};
afterEach(() => setWholePostSender(null));

describe("the post bar's send-to-note button", () => {
  it("is not drawn while the passages feature has handed over no sender", () => expect(draw(post()).drawn).toHaveLength(0));
  it("is drawn, as an icon with its words in the label, for a post that can be quoted, and sends that whole post", () => {
    const sent: ReadingPost[] = [];
    setWholePostSender((p) => void sent.push(p));
    const p = post();
    const r = draw(p);
    expect(r.drawn).toHaveLength(1);
    expect(r.drawn[0]?.text).toBe("");
    expect(r.drawn[0]?.opts).toMatchObject({ icon: "file-input", label: "Send this post to a note" });
    r.tap();
    expect(sent).toEqual([p]);
  });
  it("is not drawn for your own post, a withdrawn one or one of a blyg you do not follow", () => {
    setWholePostSender(() => undefined);
    expect(draw(post({ own: true })).drawn).toHaveLength(0);
    expect(draw(post({ withdrawn: true })).drawn).toHaveLength(0);
    expect(draw(post({ subscriptionId: "" })).drawn).toHaveLength(0);
  });
});
