export const INTRO: string;
export function clean(text: unknown, max?: number): string;
export function section(body: string | null | undefined, heading: string): string;
export function renderNotes(i: {
  sourceSha: string;
  lastSha: string;
  repo: string;
  ancestor: (a: string, b: string) => boolean;
  log: (a: string, b: string) => { sha: string; subject: string }[];
  prsFor: (sha: string) => { number: number; title: string; body: string | null; merged: boolean; base: string }[];
}): string;
