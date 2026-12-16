// #254: "Save today's headlines and links to a note": the one explicit way an edition's contents reach the vault. What is saved is limited to each story's headline and, for each post, a
// link to where it lives on the web (the post's own page) with its first words as the link text, and who wrote it; nothing of the posts' bodies. Pure: the note's name and text.
// Opening or refreshing the Daily never calls this; only the menu row does, on a tap.

export interface NotePost {
  /** The first words of the post (its link text). */
  title: string;
  /** The post's own page, or null when it declares none. */
  url: string | null;
  /** The blyg it is from. */
  blyg: string;
  author: string | null;
}

export interface NoteStory {
  headline: string;
  posts: NotePost[];
}

export interface EditionNote {
  /** The note's name, without folder or extension. */
  name: string;
  text: string;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** Text that cannot break a Markdown link or a heading: brackets, line breaks and the markers of a heading or a list are flattened. */
const plain = (s: string): string => s.replace(/[[\]\n\r]/g, " ").replace(/\s+/g, " ").trim();
const safeUrl = (u: string | null): string | null => (u !== null && /^https?:\/\/\S+$/i.test(u) ? u.replace(/[()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`) : null);

const line = (p: NotePost): string => {
  const who = [p.blyg, p.author].filter((x): x is string => x !== null && x.trim() !== "").map(plain).join(" · ");
  const title = plain(p.title) === "" ? "(no text)" : plain(p.title);
  const url = safeUrl(p.url);
  return `- ${url ? `[${title}](${url})` : title}${who === "" ? "" : ` — ${who}`}`;
};

/** The note for an edition: `day` is the edition's day, `now` when it was saved (both local dates), `taken` says whether a note of that name exists. */
export function editionLinksNote(day: Date, now: Date, stories: readonly NoteStory[], singles: readonly NotePost[], taken: (name: string) => boolean = () => false): EditionNote {
  const base = `Daily ${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} links`;
  let name = base;
  for (let n = 2; taken(name) && n < 1000; n++) name = `${base} ${n}`;
  const out: string[] = [`# The Daily, ${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`, "", `Saved from the Daily on ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}. Headlines and links only: the posts' texts stay with their authors.`];
  for (const s of stories) {
    out.push("", `## ${plain(s.headline) === "" ? "A story" : plain(s.headline)}`, "", ...s.posts.map(line));
  }
  if (singles.length > 0) out.push("", "## Other posts", "", ...singles.map(line));
  return { name, text: `${out.join("\n")}\n` };
}
