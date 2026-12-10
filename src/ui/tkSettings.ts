// The "AI-generated blocks" part of the settings tab (feature `tk`): one switch per catalog model, a field for a model id of your own, and a remove button for each.
// Draws itself again after every change; the list of models is what the picker shows (src/ui/TkModelPicker.ts).
import { Notice, Setting } from "obsidian";
import { addCustomModel, removeCustomModel, setModelEnabled, TK_CATALOG, type TkSettings } from "../core/tkModels";

export interface TkSettingsHost {
  get: () => TkSettings;
  set: (next: TkSettings) => void;
}

export function drawTkModels(el: HTMLElement, host: TkSettingsHost): void {
  const paint = (): void => {
    el.empty();
    const tk = host.get();
    for (const m of TK_CATALOG) {
      new Setting(el).setName(m.label).setDesc(m.id).addToggle((t) =>
        t.setValue(tk.models.includes(m.id)).onChange((on) => {
          host.set(setModelEnabled(host.get(), m.id, on));
        }),
      );
    }
    for (const id of tk.custom) {
      new Setting(el)
        .setName(id)
        .setDesc("Your own model id")
        .addToggle((t) => t.setValue(tk.models.includes(id)).onChange((on) => host.set(setModelEnabled(host.get(), id, on))))
        .addButton((b) =>
          b.setButtonText("Remove").onClick(() => {
            host.set(removeCustomModel(host.get(), id));
            paint();
          }),
        );
    }
    let typed = "";
    new Setting(el)
      .setName("Add a model id")
      .setDesc("One word, for example the id the provider gives the model. It is written into the note as typed.")
      .addText((t) => t.setPlaceholder("my-model-1").onChange((v) => (typed = v)))
      .addButton((b) =>
        b.setButtonText("Add").onClick(() => {
          const r = addCustomModel(host.get(), typed);
          if (!r.ok) return void new Notice(r.message, 8000);
          host.set(r.tk);
          paint();
        }),
      );
  };
  paint();
}
