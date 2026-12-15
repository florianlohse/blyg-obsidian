// Open the Reader (as the commands do) and show one post in it. False when no Reader view could be found afterwards.
import type { App } from "obsidian";
import type { ReadingPost } from "../studio/reading";
import { BLYG_READER_VIEW, BlygReaderView } from "../ui/ReaderView";

export async function showInReader(app: App, openReader: () => Promise<unknown>, post: ReadingPost): Promise<boolean> {
  await openReader();
  const view = app.workspace.getLeavesOfType(BLYG_READER_VIEW).map((l) => l.view).find((v): v is BlygReaderView => v instanceof BlygReaderView);
  view?.openPost(post);
  return view !== undefined;
}
