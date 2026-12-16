// #272: change who sees an item's list of responses. The steps, with every dependency injected (tests/app/audience.test.ts): read the item fresh (its revision, its state), show the consequence
// sheet, and only on a yes send one `PATCH /items/{id}` that says which revision it acts on. A refusal or a changed item says so and changes nothing. Nothing is written to the note.
import type { StudioClient } from "../studio/client";
import type { StudioResponsesMode } from "../studio/types";
import { responsesSheet, type ConsequenceSheet } from "./audience";

export interface AudienceChangeDeps {
  client: Pick<StudioClient, "getItem" | "setResponses">;
  /** Show the sheet; true: confirmed. */
  confirm: (sheet: ConsequenceSheet) => Promise<boolean>;
  notify: (text: string, ms?: number) => void;
}

export type AudienceChange = "changed" | "same" | "cancelled" | "failed";

export async function changeResponses(deps: AudienceChangeDeps, id: string, to: StudioResponsesMode): Promise<AudienceChange> {
  try {
    const fresh = await deps.client.getItem(id);
    if (fresh.kind !== "ok") {
      deps.notify(fresh.kind === "not-found" ? "The Studio has no such item. Nothing was changed." : fresh.kind === "forbidden" ? "Your token cannot change this. It needs the permission “owner:draft”. Nothing was changed." : "The Studio did not answer. Nothing was changed.", 8000);
      return "failed";
    }
    const item = fresh.value;
    if (item.responses === undefined) {
      deps.notify("This Studio does not say who sees the responses, so the plugin cannot change it. Change it in the Studio. Nothing was changed.", 9000);
      return "failed";
    }
    const sheet = responsesSheet(item.responses, to, item.status);
    if (sheet === null) return "same";
    if (!(await deps.confirm(sheet))) return "cancelled";
    const done = await deps.client.setResponses(id, to, item.revision);
    if (done.kind === "ok") {
      deps.notify(to === "show" ? "Responses are shown on this item." : to === "hide" ? "Responses are hidden on this item." : "This item follows the Studio's setting for responses.", 6000);
      return "changed";
    }
    deps.notify(done.kind === "conflict" ? "The item changed in the Studio since it was read. Nothing was changed; try again." : done.kind === "forbidden" ? "Your token cannot change this. It needs the permission “owner:draft”. Nothing was changed." : "The Studio did not accept the change. Nothing was changed.", 9000);
    return "failed";
  } catch {
    deps.notify("The Studio could not be reached. Nothing was changed.", 8000);
    return "failed";
  }
}
