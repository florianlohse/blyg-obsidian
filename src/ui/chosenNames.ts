/**
 * #212: a closed phone dropdown cuts a long blyg name with an ellipsis, and a native select cannot wrap its text. So a choice that is set
 * and whose name is long is also written out in full, wrapping, under the filter row. Short names need no second line.
 */
export const LONG_CHOICE = 14;

export interface Chosen { label: string; text: string; isSet: boolean }

/** The choices that need their full name shown: set, and longer than a closed dropdown on a phone shows. */
export function longChoices(chosen: Chosen[]): Chosen[] {
  return chosen.filter((c) => c.isSet && c.text.trim().length > LONG_CHOICE);
}

/** Draws one wrapping line per long choice right after `controls` (the row of dropdowns); returns nothing when no choice is long. */
export function drawChosenNames(controls: HTMLElement): void {
  const chosen: Chosen[] = [];
  controls.querySelectorAll("select").forEach((el) => {
    chosen.push({ label: el.getAttribute("aria-label") ?? "", text: el.selectedOptions[0]?.text ?? "", isSet: el.classList.contains("is-set") });
  });
  const long = longChoices(chosen);
  if (long.length === 0) return;
  const box = createDiv({ cls: "blyg-reader-chosen" });
  for (const c of long) box.createDiv({ text: `${c.label}: ${c.text}` });
  controls.after(box);
}
