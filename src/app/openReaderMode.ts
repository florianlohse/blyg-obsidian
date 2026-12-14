// "Open Feed" and "Open Daily" (#448): each always shows the mode it names. One reader tab holds either mode, so an open reader is switched and brought forward, never doubled;
// only when none is open (in the main area) is a tab made. The sidebar reader is its own place and is left alone. The saved mode follows, so a later "Open reader" agrees.
import type { App, WorkspaceLeaf } from "obsidian";
import { setReaderMode, viewOf, type ReaderMode } from "../ui/readerMode";

export async function showReaderMode(app: App, mode: ReaderMode): Promise<void> {
  const { workspace } = app;
  const inSidebar = (leaf: WorkspaceLeaf): boolean => (leaf.getRoot() as unknown) === (workspace.rightSplit as unknown);
  const inMain = (type: string): WorkspaceLeaf | undefined => workspace.getLeavesOfType(type).find((leaf) => !inSidebar(leaf));
  const here = inMain(viewOf(mode));
  const leaf = here ?? inMain(viewOf(mode === "feed" ? "digest" : "feed")) ?? workspace.getLeaf("tab");
  setReaderMode(mode);
  if (!here) await leaf.setViewState({ type: viewOf(mode), active: true });
  await workspace.revealLeaf(leaf);
  workspace.setActiveLeaf(leaf, { focus: true });
}
