// "New" in a story: a member is new only when the edition's record first saw it AFTER the story's text was written (the `ai/` entry's `at`). Members that predate the text, such as ones
// a device holds only now, join the story silently: no "+N new posts", no rewrite. A text with no usable time treats every member as older.
import type { EditionRec, StoryRec } from "./edition";

/** The members of `story` that are not in the text's post set and were first seen after `textAt` (a number above 0). Ids only, in the story's order. */
export function newMembers(rec: Pick<EditionRec, "seen">, story: Pick<StoryRec, "textPosts">, members: readonly string[], textAt: number | undefined): string[] {
  if (!story.textPosts || typeof textAt !== "number" || !(textAt > 0)) return [];
  const have = new Set(story.textPosts);
  return members.filter((id) => {
    if (have.has(id)) return false;
    const first = rec.seen[id];
    return typeof first === "number" && first > textAt;
  });
}
