// The model picker of "AI-generated blocks" (feature `tk`): the models the person ticked in the settings (the last used first), then "No model named".
// Typing filters, Enter picks. Resolves with the model id (null: no model named) or undefined when the window is closed without a choice.
import { FuzzySuggestModal, type App } from "obsidian";
import { pickerModels, type TkSettings } from "../core/tkModels";

export interface TkChoice {
  id: string | null;
  label: string;
}

export function tkChoices(tk: TkSettings): TkChoice[] {
  return [...pickerModels(tk).map((m): TkChoice => ({ id: m.id, label: m.label === m.id ? m.id : `${m.label} (${m.id})` })), { id: null, label: "No model named" }];
}

export function pickTkModel(app: App, tk: TkSettings): Promise<{ model: string | null } | undefined> {
  return new Promise((resolve) => {
    let chosen = false;
    class TkModelPicker extends FuzzySuggestModal<TkChoice> {
      getItems(): TkChoice[] {
        return tkChoices(tk);
      }
      getItemText(item: TkChoice): string {
        return item.label;
      }
      onChooseItem(item: TkChoice): void {
        chosen = true;
        resolve({ model: item.id });
      }
      override onClose(): void {
        super.onClose();
        // Obsidian closes the window first and then reports the choice: wait one turn before calling it a cancel.
        window.setTimeout(() => {
          if (!chosen) resolve(undefined);
        }, 0);
      }
    }
    const modal = new TkModelPicker(app);
    modal.setPlaceholder("Which model wrote this text?");
    modal.open();
  });
}
