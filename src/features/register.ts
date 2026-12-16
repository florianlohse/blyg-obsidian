// The one place the plugin asks the registry before it registers a switchable feature's entry points (commands, ribbon icons, views). Off: the feature's
// register function is not called, so nothing of it exists. Switching takes effect after a reload (the settings tab says so).
import type { Plugin } from "obsidian";
import { registerDigest, type DigestDeps } from "../digest/register";
import { registerShareEntry, type ShareEntryDeps } from "../app/shareEntry";
import { registerPassages } from "../app/passageEntry";
import { registerTk } from "../app/tkEntry";
import { registerMentionSuggest } from "../app/mentionEntry";
import { createContactBook } from "../app/contactBook";
import { routeFor } from "../core/routes";
import { registerRestoreVersion } from "../app/restoreVersionEntry";
import { registerPassageDraft } from "../app/passageDraftEntry";
import { registerDevCommands } from "../dev/drawBench";
import type { ReaderContrast } from "../ui/readerLook";
import type { Features } from "./registry";

export interface FeatureEntryDeps {
  digest: DigestDeps;
  share: ShareEntryDeps;
  contrast: () => ReaderContrast;
  /** Save the settings (the model picker remembers the model chosen last). */
  save: () => Promise<void>;
}

export function registerFeatureEntries(plugin: Plugin, features: Features, deps: FeatureEntryDeps): void {
  // Story rules v2 is parked (#449): the Daily is v1 in every build, development builds included. The Daily gets no rules reader, so a v2 choice left in the settings is never applied.
  const digest: DigestDeps = Object.fromEntries(Object.entries(deps.digest).filter(([k]) => k !== "storyRules")) as unknown as DigestDeps;
  if (features.enabled("daily")) registerDigest(plugin, features.enabled("digest-ai") ? digest : { font: deps.digest.font, ...(deps.digest.photos ? { photos: deps.digest.photos } : {}), time: deps.digest.time, ...(deps.digest.set ? { set: deps.digest.set } : {}), readList: deps.digest.readList, ...(deps.digest.reader ? { reader: deps.digest.reader } : {}), mode: deps.digest.mode, ...(deps.digest.notes ? { notes: deps.digest.notes } : {}), ...(deps.digest.markRead ? { markRead: deps.digest.markRead } : {}), ...(deps.digest.markUnread ? { markUnread: deps.digest.markUnread } : {}), ...(deps.digest.replyTo ? { replyTo: deps.digest.replyTo } : {}), ...(deps.digest.ownIds ? { ownIds: deps.digest.ownIds } : {}), ...(deps.digest.shelf ? { shelf: deps.digest.shelf } : {}), ...(deps.digest.data ? { data: deps.digest.data } : {}) });
  if (features.enabled("share-open")) registerShareEntry(plugin, { ...deps.share, enabled: () => features.enabled("share-open") });
  if (features.enabled("passages")) {
    registerPassages(plugin, { settings: deps.share.settings, build: deps.share.build });
    registerPassageDraft(plugin, { settings: deps.share.settings });
  }
  if (features.enabled("mention-suggest")) {
    const book = createContactBook({ build: deps.share.build, now: () => Date.now() });
    registerMentionSuggest(plugin, { inStudioRoute: (path) => routeFor(deps.share.settings().routes, path)?.mode === "studio", book: () => book.contactBook() });
  }
  if (features.enabled("restore-version")) registerRestoreVersion(plugin, { build: deps.share.build });
  if (features.enabled("tk")) {
    const settings = deps.share.settings;
    registerTk(plugin, {
      tk: () => settings().tk,
      rememberModel: (id) => {
        const tk = settings().tk;
        if (id === null || tk.last === id) return;
        tk.last = id;
        void deps.save();
      },
    });
  }
  registerDevCommands(plugin, deps.contrast, (id) => features.enabled(id));
}
