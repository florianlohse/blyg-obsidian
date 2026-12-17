/** The masthead's kicker. Whether the AI wrote the edition is no longer said here: the AI-off digest carries its own indicator (a chip under the masthead). */
export const kickerOf = (earlier: boolean): string => (earlier ? "Earlier edition" : "Your digest");
