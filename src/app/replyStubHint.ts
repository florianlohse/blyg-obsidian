// The origin a reply note says its target lives at, read from the note's `blyg_stub_of` property, as a hint for finding the target when the reply's line is drawn.
// Only a property that names the very item asked about counts; anything else is no hint. Pure; moved out of main.ts unchanged in behaviour.
export function stubOriginHint(stub: unknown, id: string): string | null {
  if (typeof stub !== "object" || stub === null) return null;
  const s = stub as { id?: unknown; origin?: unknown };
  return s.id === id && typeof s.origin === "string" ? s.origin : null;
}
