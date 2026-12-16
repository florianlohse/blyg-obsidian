# What the plugin reads in your vault and on your clipboard

The community review lists two "recommendations" about this: **vault enumeration** and **clipboard access**. This page says where each happens, why, and what leaves the device. Network hosts are in the README ("What is sent where"). Nothing here is hidden, background or sent without a tap: every clipboard access is the direct result of a button or a command, and no note text is read from the vault except for the notes the plugin is asked about (below).

`tests/data-access.test.ts` fails when a call site is added or removed without this page being updated.

## Listing the vault's notes (`getMarkdownFiles`, `getFiles`)

Obsidian has no index from a front-matter value to a note, and no case-insensitive path lookup, so these are the only ways to answer the questions below. Each call keeps what it needs (a route folder, a front-matter value) and drops the rest; none sends anything by itself.

| Where | Question it answers | Narrowed by | What leaves the device |
|---|---|---|---|
| `src/main.ts` `exists` (collision check) | Is there already a file at this path, ignoring upper/lower case (iOS and macOS file systems do)? | compares paths only; reads no note | nothing |
| `src/main.ts` `pickerCandidates` | Which of my published notes can "Insert quote/link" offer? | only notes under a route of mode blyg are read | nothing (the choice is written into the open note) |
| `src/main.ts` repost map | Which of my Studio notes already hold an item of this blyg? | only notes under a route of mode studio; front matter only | nothing |
| `src/main.ts` Studio import list | Which Studio items already have a note here (so they are not offered again)? | only notes under a route of mode studio | nothing; the import creates notes, it sends none |
| `src/main.ts` `openOwnItem` | Which note holds the item with this id ("Open note" in the reader)? | front matter `blyg_id` only | nothing |
| `src/app/shareEntry.ts` `openOwn` | Same, for an address that came from outside | front matter `blyg_id` only | nothing |
| `src/platform/obsidianVault.ts` `notesWithBlygId` | Which note carries this item id (bringing a Studio's copy in, withdrawal, ids)? | front matter `blyg_id` only | nothing; a note's text goes to the Studio only on your tap on Publish, and only if it is under a route |
| `src/app/passageEntry.ts` destination notes | Which note do you want to send a selected passage to (the picker)? | you choose; the list shows names and paths | nothing; the passage is written into the note you pick |
| `src/platform/obsidianNotes.ts` related notes | Which of my notes share words with the post I am reading (the button "Related notes", #250)? | only the folders you list under Settings, Related notes; with none listed nothing is read; a note outside them is never read; at most 1500 notes and the first 20,000 characters of each | nothing; the matching runs on the device and the window shows note names and the matched words |

A note outside every route folder is never published: "a path that matches no route is refused".

## The clipboard (`navigator.clipboard`)

| Where | Direction | Trigger | Detail |
|---|---|---|---|
| `src/ui/TextModal.ts` | write | the **Copy** button of a text window | copies the text shown in that window (an address, the digest's request text); if the clipboard is blocked the text is selected to copy by hand |
| `src/ui/WebQuoteModal.ts` | read | the **Paste** button of the web-quote window | puts the address from the clipboard into the link field of that window |
| `src/app/shareEntry.ts` | read | the command **Open post address from clipboard** (experimental, off until switched on) | reads one address to open that post in the reader; empty or unreadable clipboards are said, not retried |
| `src/app/tkEntry.ts` | read | the command **Paste as AI-generated…** (experimental, off until switched on) | reads the text to paste and marks it as AI-generated in the open note; an empty or unreadable clipboard is said, nothing is inserted |

The clipboard is never read in the background, on startup, on a timer or on focus, and its text is not stored or logged.
