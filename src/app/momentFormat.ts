// The one place the plugin formats a date with Obsidian's `moment`: a template's `{{date:FORMAT}}` and `{{time:FORMAT}}` are moment.js formats (the user's own), so the
// formatting itself is moment's. `moment` is declared through the `moment` package, which is not always resolvable where the plugin is analysed; this adapter
// states what it needs (call it with a Date, call `.format(string)` on the result) and checks it at run time instead of trusting a type that may be missing.
import { moment } from "obsidian";

type MomentFunction = (input: Date) => { format(format: string): unknown };

function isMomentFunction(value: unknown): value is MomentFunction {
  return typeof value === "function";
}

/** A formatter for one instant: `(format) => text`. Local time, like Obsidian's own templates. */
function formatterFor(now: Date): (format: string) => string {
  if (!isMomentFunction(moment)) throw new Error("Obsidian's date formatter is not available");
  const instant = moment(now);
  return (format) => {
    const text = instant.format(format);
    if (typeof text !== "string") throw new Error("Obsidian's date formatter returned no text");
    return text;
  };
}

/** The `date` and `time` of a template for one instant: a bare `{{date}}` is YYYY-MM-DD, a bare `{{time}}` HH:mm, `{{date:FORMAT}}` is the user's moment.js format. */
export function templateClock(now: Date): { date: (format?: string) => string; time: (format?: string) => string } {
  const format = formatterFor(now);
  return { date: (f) => format(f ?? "YYYY-MM-DD"), time: (f) => format(f ?? "HH:mm") };
}
