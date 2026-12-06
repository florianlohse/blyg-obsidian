/** #327: the masthead of an edition no AI wrote any story of says so; the AI-edited edition and the earlier editions keep their kicker as it was. */
export const kickerOf = (earlier: boolean, edited: boolean): string => (earlier ? "Earlier edition" : edited ? "Your digest" : "Your digest · not edited by AI");
