# Changelog

All notable changes to the Blyg plugin. The format follows [Keep a Changelog](https://keepachangelog.com/); versions follow
`x.y.z` for releases, `x.y.z-rc.N` for release candidates (public pre-releases of the same build) and `x.y.z-dev.N` for development pre-releases (see `docs/RELEASING.md`).

The public release job (`release-public.yml`) refuses a version that has no `## [x.y.z]` section here, and the text of that section
becomes the release notes. Write entries for people who use the plugin, not for the code.

## [Unreleased]

### Works with newer Studios

- Studio releases up to 0.80.0 (API contract 7.7) are accepted: the plugin was checked against 0.80.0's published API description, and every call it makes only gained optional things since 0.73.1. The Studio's update check no longer has to stop at "the plugin must support it first".

### Changes

- The open post's Reply bar sits right above Obsidian's floating bottom bar on iPhone; the blank band under Reply (the safe area was counted twice) is gone.

- The open post's header on a phone: the line under the blyg's name no longer overlaps ("In the digest: …" is cut with an ellipsis, never over the time), and "Send to note" is a small icon on narrow screens instead of a clipped link. In the Daily, the "Unread only" button is now an "All | Unread N" switch in the top right corner of the header (it replaces the "Digest · section · N unread" counter), and "Read N unread posts" in the contents sits on the right.

- **@handle suggestions:** typing `@` in a note of a Studio folder offers your Studio's address book (contacts); choosing one only writes the handle. In the Reader, a post card's long-press menu has **Add author to address book…** (needs the token permission `owner:manage`). Studios without an address book show nothing.
- The panel has a folded **Audience** block for an item of your Studio: what its visibility is (a public item cannot be made private again), and **Public responses** (Studio's setting, Show, Hide) with a sheet that says what changes before it does. No new version is made.
- An open post that was revised shows its newest change note as a quiet line (**Changed in version 3: …**) with **All versions** opening the full history. A revised post with no note says **Revised in version N**.
- **TL;DR** for an open post (only with the AI layer on, and only for posts of some length): one tap writes a short summary, labelled as written by the model, not the author. The post is not changed or marked read, and nothing is kept after the session. It uses the same model, key, agreement and token count as the Daily, and shows in "Show what the digest sent".
- Settings show a quiet **A newer Studio is available** line when your Studio itself has seen a newer release; nothing is shown when it cannot say.
- The hopper picker has a **Manage hoppers in Studio** link, and the Sources window links to the list of blygs on blygger.com. Nothing is read from that site by the plugin.
- In the Daily, a reply to a post from before the edition shows that post as a quiet **Earlier, from …** line under the reply. It opens the older post and is not counted as part of the edition.
- **Related notes** for an open post: a button finds notes that share words with it, only in the folders you list under Settings, Related notes. The matching runs on this device, nothing is sent, and notes outside those folders are never read.
- **Studio: restore an earlier version into this note** (a command, for the note of one of your items): pick a published version, see what the note's text would become, and replace it. Properties stay, nothing is sent, and a change you make while the window is open is never overwritten.
- The Daily's menu has **Refresh and re-sort this edition** (with the AI layer on, for today's edition): it fetches new posts and sorts the same edition into sections again. It never starts a second edition. The AI write shows its estimate first and waits for Send, and it never counts as the edition's one automatic write.
- The Daily's menu has **Save headlines and links to a note**: one tap makes a new note with today's story headlines and a link to each post (not their texts). Opening or refreshing the Daily never writes to your vault.
- **Versions** of a post you follow: press and hold a post that has been edited (or tap the history button in the open post) to see every version with its date and change note, and, for each, the words it added and took out.
- **Link in a new post**: press and hold a post in the Feed, or tap the link button in an open post, to start a new fragment whose first line is a link to that post. It is a normal draft note; edit or delete it as you like.
- You can put a post of a blyg you follow into one of your hoppers: press and hold the post in the Feed and choose **Add to hopper…**, or tap the folder button in an open post. Switches show the hoppers that already hold it and change the Studio at once.
- A plain link to one of your items is now said as "linked to you" in Mentions, instead of the vague "mentioned you", so it is told apart from a reply, a quote, a fork and a citation.
- A formula (MathML) in a post you read now shows as its text form in code style (its own TeX or text when the post carries one) instead of vanishing.
- The Feed menu has **Search posts**: type two letters or more and the Studio's search lists the posts of the blygs you follow, also older ones the Reader has not loaded; tap one to open it.
- The Feed's Sort & filter menu has a **Mark N as read** button: it marks the posts the list shows as read, one after the other, and stops at the first refusal from the Studio.
- With two Reader tabs open, the "In the digest" chip opens the Daily in the tab you tapped it in, not in the first Reader tab.
- The Daily has a **Saved** section at the end of today's page (and a line in Contents) listing the posts you saved for later, also older ones. It is a reading list: it changes neither the edition's unread count nor the order Next walks.
- "Read N unread posts" in the Daily now says so when it cannot open the post, instead of doing nothing.
- After following a blyg, Sources says the Studio fetches by itself and the window can be closed, and shows a small spinner beside a blyg that has not been fetched yet.
- The AI model for the digest now defaults to the low-cost Haiku 5.5 for new setups. A model you chose before is kept.
- Refresh no longer says "Up to date" after a read that failed; it shows the failure. A Daily fill that was cut off part-way is read again on the next Refresh instead of being counted as a whole read, and the saved coverage of the window is written only after the posts it describes.
- Writing panel: with text selected in a note, “New fragment” and “New thread” turn to the accent colour and a line under them says what happens (“Extract selection · 42 words · replaced here by an embed”). If the selection is longer than a fragment may be, “New fragment” is greyed out with the reason and “New thread” stays available.
- The Feed's menu says how many posts your choices leave (“12 of 87 posts”).
- “List reposted items” warns when an old item appears on more than one line (a note reposted twice) and marks those lines.
- Mentions: Show dismissed lists the mentions you dismissed, and Restore brings one back.
- A reply shows a quiet "In response to" line above its text; it opens the post it answers.
- The unedited Daily has its own look: plain headline type and the author in the accent colour. The Rename button is gone from Blygs I follow.
- The Feed's menu shows its sort and filter choices as soon as it opens, and the menu button opens and closes the whole thing (your choices stay). The settings entry is now “Advanced feed settings” and opens the plugin's settings at the Reader section.
- The Daily's menu is down to the immediate controls: Digest time (with a note that a new time applies from the next edition), Show what the digest sent, Copy a report and “Advanced reader settings”, which opens the Daily section of the plugin settings. “Write automatically” stays in the settings. Stories always use the current grouping (the experimental switch is parked).
- New command “Open Feed”. “Open Feed” and “Open Daily” always show the mode they name, in the reader tab that is already open.
- In the Daily, a post that answers one of your own items looks as it does in the Feed (green edge and “reply to you”), and a reply's preview shows the author's answer instead of the quote it opens with.

### Fixes

- A reply note that opens with the cursor on its quote line (Obsidian puts it there when it opens a note, also after a restart) now shows the preview of the quoted post, not Obsidian's "… is not created yet" box. Tap into the line, or "Edit line", to see and edit it as written.
- Your own published posts now take part in the Daily like anyone else's: they are placed in stories, conversations with others and the Mixed bag, and counted once even if you also read your own blyg.
- Mentions that the Studio has not verified yet are listed, and Refresh in the Daily reads your mentions too, so a response no longer shows in the Feed but is missing from Mentions and the Letters.
- With "Write the digest automatically" on, the first time you open a new edition the Daily updates itself once, so the edition writes without a tap (it still only runs when the Daily is open).
- The Daily and the Feed start from the same list of posts after either is refreshed. When an update could not read back to the start of the edition, the note now says what may be missing and what to do.
- On a phone, the Daily's "Unread only" switch is a small icon at the left of the row under the post header (after the read mark and Save), within thumb reach.
- A new note made from a template that holds only properties no longer starts with an empty first line.
- The Daily's date no longer breaks inside a word on a phone: the date keeps its longest word whole and is a little smaller on narrow screens.
- The Daily menu's Settings entry asks again for this plugin's tab when the settings window opened on its main screen.
- A long status message in the Feed (such as a dismissed or refused mention) wraps on its own line instead of being cut off.
- The passage destination picker wraps long folder paths, and the “Start a new thread” button wraps its label and hint inside the button.
- AI-generated blocks: marking or pasting a list (or a heading, quote or table) as AI-generated now puts the opener on a line of its own, so the first bullet is a real bullet and all bullets line up. A block marked earlier keeps its look: press Enter right after the `=` of its opener.

### AI-generated blocks (experimental, off until switched on)

- Mark text you generated elsewhere as AI-generated: “Mark selection as AI-generated…”, “Paste as AI-generated…”, “Change model of AI-generated block…” and “Remove AI-generated mark” (also in the editor menu), with a model picker fed by a list you choose in the settings. The note holds Blygger Studio's own grammar, `[TK]impyrt <model>=…[/TK]`. Nothing is sent to any AI model.
- Such text shows in Live Preview and Reading view of every note as a dotted block or underline with an “AI · model” label. A Studio route publishes it as written (the Studio discloses it as generated text); malformed or empty blocks are refused before anything is sent. A GitHub route refuses a note that has one.

## [1.2.0] — 2026-12-08

**A personal newspaper inside your Obsidian vault.** The Daily now reads like a paper: sections and stories, picture thumbnails, a Contents that shows what you have not read yet, and a quicker road from reading to your own notes.

### The Daily

- **Picture thumbnails.** A story or post that carries a picture gets a small grayscale thumbnail with a fine dot screen, beside its summary, with "+N" when there are more. Setting: "Pictures in the Daily". By default pictures load automatically from the author's server, which tells that server you opened the Daily; choose "Load on tap" to load one only when you tap it. Pictures from your own Studio always load.
- **Reading progress.** Contents lists each section as unread/total and mutes a finished section. A line under it says how far you are ("23 of 32 posts read"), and "Read 9 unread posts" opens the first unread post in page order.
- **Unread only.** In an open post, Previous and Next can skip posts you have read (the switch was called "Skip read" in development builds). It stays as you leave it.
- **A calmer page.** Image-only posts read "Image post"; an earlier edition says so; a page no AI wrote says "not edited by AI"; the "Catch up" line is gone; Contents rows have a dotted leader instead of rules.
- **Devices agree.** A second device that opens an edition and lacks a post it was made from (for example the one behind a Letter) now reads your list once on its own, with no AI request, instead of waiting for you to tap Refresh. When two devices wrote different headlines for one story, both now show the shared one.
- **Contents folding.** Folding the Contents hides the section list and the progress line; "Read N unread posts" stays, and is gone when nothing is unread.
- **Copy a report.** The Daily's menu can copy a text report of what the page holds (counts and ids, no post text), to paste when something looks wrong.
- **Optional AI summary** (off by default, your own API key): headlines and short summaries of stories. Nothing is sent until you turn it on and give a key; "Show what the digest sent" lists every request.

### Reading and writing

- Opening a post no longer shifts its header as details arrive, and "Saving…" is shown in the status line without being cut off.
- A post your Studio has not fetched yet is fetched once on its own; the warning appears only if that fails.
- First run: the reader explains how to connect a Studio, with "Check connection" and "Open plugin settings".
- Insert quote lists the posts you opened most recently first. Your own items insert as ordinary Obsidian links and embeds, and the Reception footer stays out of embedded notes.

### Experimental

Off by default in the release; the switches are under Settings, Experimental features, except where stated.

- **Send to note.** Select a passage in the reader, or send the whole open post, into a note in the folders you choose.
- **Join line breaks (a note's side panel).** Per note, publish hard-wrapped paragraphs as flowing text; one tap to switch back and republish.

## [1.1.2] — 2026-11-29

A quality release: nothing new to use, a few small look changes, and a trust improvement.

### Changed

- **Fonts.** On Apple devices the Serif option now uses Iowan Old Style or Georgia where it used the system serif, and the Monospace option uses SF Mono or Menlo. The choice of font in the reader and the Daily is unchanged, and no font is downloaded.
- **Small touches.** Link buttons are underlined in the muted text colour. In the Daily, pressing a story's summary now underlines the summary itself (it no longer also dims the headline). The dotted line under words others quoted is drawn as a thin border.
- **Dates in templates.** The dates and times a template fills in (`{{date}}`, `{{time}}`, with your own moment.js format) go through one checked code path; nothing changes for you.

### Trust

- **Build provenance.** The three files of a release (`main.js`, `manifest.json`, `styles.css`) are now attested by GitHub before they are published, so you can check that a download comes from this repository's release workflow: `gh attestation verify main.js --repo <owner>/<repo>`.
- **What the plugin reads.** A new page lists where the plugin looks through your vault's notes and when it touches the clipboard (always a button or a command of yours): `docs/DATA-ACCESS.md`.

## [1.1.1] — 2026-11-28

### Fixed

- The "Send to note" bar that appears when you select text in a post is lifted above the phone's bottom bar through a style rule instead of an inline style. It looks and behaves the same; this is a maintenance fix to meet the plugin directory's review.

## [1.1.0] — 2026-11-27

**Works with Studio 0.73.** Studio 0.51.0 or newer, tested against 0.51.0 and 0.73.1. The plugin used to refuse Studios newer than 0.72; it now accepts 0.73 (API contract 7). Private items in the Studio (its notebook) are not published, edited or withdrawn from the plugin, and a publish from the plugin always asks for a public publish, even if your Studio's default is private.

**Read and save.** Three features that were behind a switch are now part of the plugin: the Daily, Save for later and Reception. Everything else that is new is still experimental and off until you switch it on.

### What's new

**The Daily.** A newspaper page of what the blygs you follow posted. Open it from the ribbon, the command "Open Daily", or the Feed | Digest switch in the reader.

- Stories (several posts on one subject) come first, single posts follow, and corrections to posts you may have read are listed apart. A new edition starts at the first open after your Digest time (default 07:00; set it in the Daily's menu or in Settings → Daily). The date under the title opens older editions (a small ▾ appears when there are some), shown read-only with a way back to today; the date is always written in English.
- Tap a story's "+" to unfold it. Posts and stories you have read stay in place, dimmed, with a small check circle. Press and hold a post or story for a quick menu (open, reply, save for later, mark read or unread); one press opens one menu.
- Next and Previous in an open post walk the whole list you came from, and the counter says which ("Digest 4 of 12", "Feed 9 of 38"). Back returns to where you were.
- One Refresh, and the same header order in the feed and the Daily: menu, Refresh circle, then the Feed | Digest switch. The circle is the only update action, in both. It fetches new posts, and the line under the date tells how it went ("Fetching new posts…", "3 new posts, grouped · as of 09:52", "Nothing new · checked 09:52"). It sends nothing to an AI unless the AI summary is on, you have agreed, and "Write the digest automatically" is on.
- The Daily's menu (the hamburger) has four rows: Digest time, Write automatically (while the AI summary is on), Show what the digest sent, and Settings. A line "Digest billing this month" shows a rough estimate of what the AI writes cost this month across your devices (a guess, not a bill; it shows nothing when it cannot be worked out). Writing by hand and re-sorting are commands in the command palette: "Write the digest" and "Re-sort digest sections".
- **Daily sync between devices, new.** The edition and what you have read are shared between your devices through the plugin's settings file, so they need your vault sync to carry it. The masthead says "Synced from 2 devices" when it did.
- **An optional AI summary** (Settings → Daily digest → Use an AI model). It writes in one plain voice (there is nothing to pick). It is off until you turn it on, asks once for your agreement ("The text of posts from blygs you follow is sent to <host> to write the digest. You can see what was sent afterwards under Show what the digest sent."), and uses your own API key from Obsidian's keychain. Before a manual "Write the digest" (command palette) it shows one line with the stories, posts, requests, about how many tokens and a rough cost. **What is sent:** for each story of several posts, the text of its posts (up to 20 posts, each cut at 4,000 characters) with the authors' display names; and, when there are at least four stories, sections requests that group the stories and place single posts. They send the headlines and summaries the AI wrote for the stories and, for each single post, its author's display name and its first lines (300 characters at most); the confirm line then says "the author and the first lines of N single posts go along". **Never sent:** your notes, your Studio token, your API key. "Show what the digest sent" lists each run and keeps the request text as sent for the last three. A daily token ceiling (Settings) limits automatic writing; "Write the digest" by hand is never blocked by it, but its tokens count.

**Save for later.** Press and hold a post in the feed or the Daily and choose "Save for later", or tap the bookmark in an open post. While a save is in flight a line "Saving bookmark…" shows. Saved posts carry a small bookmark, and "Saved" under Sort & filter shows only them. The list lives on your Studio's shelf, so your other devices and the Studio's web app share it. The shelf holds 50 posts; when it is full the plugin says so and drops nothing.

**Reception.** For a note you published, see who quoted or answered it. Words in your text that others quoted are underlined with a count, and a "Reception" section at the end of the note, in editing and in Reading view, lists who quoted a paragraph, the whole note, or replied, with a short preview. Tap a mark to see who and when. Open one of your own posts in the reader and a "Reception (N)" list at its foot shows who quoted or answered it, with a short excerpt; tap a row to open that reply. It is only drawn, never written into your note; switch the marks and the section on or off under Settings → Marginalia.

**Also better.** Posts you open count as read: a post that has been open for about a second is marked read (Settings → Blyg → Reader → "Mark posts as read when I open them", on by default; your own posts are never marked, and the manual read mark works as before). "Load older posts" at the end of the feed reads 200 older posts at a time, up to 5000 posts in all. A tidier open post (the counter on the first line, Save as a bookmark, Previous and Next as icons). A post marked read in the open post shows as read in the Daily. A failed save can be tried again.

### Still experimental

Off until you switch them on under Settings → Experimental features: **Send passage to note** (with drafting selected words as a fragment or thread), **New items from a thread** (the Studio's `![[+ passage]]` and `[[+ idea]]`), and **Open a shared address**. They keep improving; this release does not promote them.

### Good to know

- **Save for later** needs a token with every permission ticked (it uses `owner:manage`) and a Studio that offers the shelf (Studio 0.67.0 or newer; the plugin says so in one line when yours does not).
- **Reception** works best on blygs you follow.
- **Marking posts as read when you open them is on by default** and needs the token permission to change read marks; turn it off in Settings → Blyg → Reader.
- The AI summary sends text to the provider you choose (by default `api.anthropic.com`) only after you agree and only when you ask for it by hand or switch on automatic writing. Single posts go along (author and first lines) in the sections requests, not in the story texts.
- Needs Obsidian 1.13.0 or newer. It works on mobile.
- If you had switched the Daily, Save for later or Marginalia on or off under Experimental features: those switches are gone, the features are on, and nothing you saved is lost. The AI summary stays off until you turn it on.
- No settings migration is needed.

**Rollback:** install the previous release (1.0.0) from its GitHub page.

## [1.0.0] — 2026-11-18

**Read the blygs you follow, answer them, and publish your own, without leaving your notes.** Blyg connects Obsidian to a Blygger Studio you own, on your desktop, iPad and iPhone.

### What's new since 0.11

**The reader (experimental).** "Open reader" shows the posts of the blygs your Studio follows as a feed of cards: who wrote it, how long ago, how long it takes to read, what is unread, what answers you.

- Sort by newest, oldest or reading time; filter by blyg, length, unread, or replies to your posts.
- Posts open as text on their own calm reading surface, with quotes shown as bars and their source named.
- Previous and Next at the foot of a post. Hold Next to mark the post read and go on.
- **Reply to what you just read:** select a passage and Reply starts a new thread that quotes exactly that passage.
- Replies you can see, mentions of your items (with Dismiss), and read marks that follow you between devices.
- It opens at once from a saved list and then catches up, so a long list does not slow Obsidian's start.

**A panel organised by what you want to do.** The note's next step comes first, as one button (Review publication, Review update, Review draft). The writing buttons are grouped under "Start writing", and the rest is folded under "Work on this note" and "Details". A fragment shows a live character counter.

**Pictures in your notes.** Images you embed from your vault are uploaded with the item, and the publish window now shows them as readers will see them, scaled to fit the window.

**Clearer setup.** "Connect your Studio" lists the steps in order, and the token step says which permissions to tick.

### Good to know

- You need your own **Blygger Studio**, version 0.51.0 or newer. Every change is tested against Studio 0.51.0 and the newest release (0.62.0 at this release).
- Needs Obsidian 1.13.0 or newer. It works on mobile.
- Your token lives only in Obsidian's keychain. For read marks in the reader and for dismissing mentions, create a token with **every permission ticked**; an existing token keeps working for publishing.
- The reader loads the newest 200 posts of the blygs you follow. Loading older posts is planned.
- No settings migration is needed.

**Rollback:** install the previous release (0.11.0) from its GitHub page.

## [0.11.0] — 2026-11-12

You can now put images in your Studio notes. Nothing else changes, and your settings carry over unchanged.

### Added

- **Images in Studio notes.** A note can embed an image from your vault, `![[photo.png]]`, `![[photo.png|a red door]]` (the text after the bar is the image's description) or `![a red door](photo.png)`, and publishing uploads it to your Studio with the item. The window shows how many images go up and how big they are. PNG, JPEG, GIF, WebP and SVG up to 5 MB are accepted, and the image has to be inside the folder of the note's route (or below it); an image that is missing, outside that folder, too big or of another kind (an iPhone HEIC photo, for example) stops the publish before anything is sent, with the line it is on. Publishing the same note again uploads nothing it does not have to, and the panel tells you about a problem image before you tap Publish. Images work in Studio routes only; the older GitHub-hosted routes still refuse them.

## [0.10.1] — 2026-11-11

The quote picker is easier to use when you paste something. Nothing else changes, and your settings carry over unchanged.

### Added

- **Settings survive a missing settings file.** If the settings file is missing or empty (a plugin folder replaced by an update tool, or a vault restored), the settings (token entry names, Studio address, routes) are restored from a copy this device keeps in the app's local storage, and a notice says so. Tokens stay in the keychain.
- **A new thread starts right under its properties.** The blank line (two, in fact) that a new thread note started with is gone: the cursor starts on the first line under the properties.
- **A reply starts with the quote, and your cursor below it.** A reply note (Reply to item, or "Reply" in the reader) starts with the quote of the item you answer, right under the properties, and the cursor waits under it after one blank line. The short-lived setting "Write a reply above the quote" is gone. (This also removes the second blank line a reply used to have above the quote.)
- **Paste an item's id.** In "Insert quote", "Insert link" and when you start a reply, you can paste the id the reader's "Copy id" gives you (the whole `[[id | "…"]]` text, or the id alone) instead of the item's address. It finds your own items and items of the blygs your Studio is subscribed to. For any other blyg, paste the item's address ("Copy url"); the picker says so.

### Changed

- **A clear "Looking up…" while an address or id is looked up.** A line with a spinner shows above the list, and the list is greyed and cannot be chosen from until the answer is in, so it is plain that you are meant to wait a moment.

## [0.10.0] — 2026-11-07

One new command, for quoting a web page. Nothing changes in how the plugin publishes or reads, and your settings carry over unchanged.

### Added

- **Insert web quote (plain Markdown).** Quote a passage from any web page, a Substack post for example: paste the passage and the page's address into a small form and get an ordinary Markdown quote with an italic source link under it. The link's text can be an alias you type; without one the address is shown shortened. Tracking parameters (`utm_…` and the like, and Substack's share parameters) are taken out of the address. Your text is kept if the app is closed while you go to the browser to copy the address. It is not a blyg item: nothing is checked, fetched or sent, and it works in any note.
- **Settings → Web quote** holds a template for the whole block, with `{quote}`, `{link}`, `{alias}` and `{url}`, so you decide where the quote, the link and any blank line go. By default the source is an italic line directly under the quote, with no blank line between.

## [0.9.1] — 2026-11-06

A small maintenance release: nothing changes in how the plugin publishes or reads.

### Added

- Issue forms for bug reports and ideas, and a security policy (`SECURITY.md`), in the repository, so a report arrives with the details that matter (versions, device, Studio).

### Changed

- The README says that pull requests are not accepted for now; ideas and fixes go into an issue.
- Development builds (the test flavour, `Blyg (dev)`, numbered `x.y.z-dev.N`) connect only to test Studios (an address ending in `.workers.dev`, or localhost), so they can never
  publish to a real Studio, and the settings say so on top. A development build does nothing while the real plugin is enabled (it says so; only one can run at a time),
  and a fresh development install starts with the test folder `Studio test/` instead of `blyg/`. None of this changes the plugin you install from here.

## [0.9.0] — 2026-11-06

The first public release (a beta). Install it through BRAT from `florianlohse/blyg-obsidian` (see the README). Release candidates are published first as
pre-releases `0.9.0-rc.N`; the text of this section is the release notes of both.

**Publish to your own Blygger Studio from Obsidian, on desktop and mobile.**

### Added

- Fragments and threads from folders you choose, with a preview of what will change before every send; failures leave a draft and your note untouched.
- Quotes (whole or a passage) and replies as stubs; find an item by pasting its address.
- Drafts-only folders, pull the Studio's copy into a note, import items written in the Studio, withdraw, delete a draft, hoppers.
- **Studio-only mode:** no GitHub account, repository or token needed.

### Changed

- Speaks **Studio API contract 5**: needs **Studio 0.51.0 or newer** (tested with Studio 0.51.0 to 0.53.0, API contract 5.2 to 5.4); older Studios are refused before anything is sent. If you ran 0.7.x, update the Studio first.
- Settings: **Advanced → Also publish to a GitHub-hosted site** is now a switch. Switching it on shows the GitHub settings right below it, in the
  same box; switching it off hides them again. Nothing you typed is deleted. If you already use a GitHub-hosted site, the switch starts on.
- A thread that is a reply now says so in plain words: the panel shows **Stub: a reply to …**, and so does the send window.
- **Studio: repost this note**, **Studio: list reposted items** and the panel's **Repost to Studio** button are only offered when you also
  use a GitHub-hosted site (they move an old GitHub-site item into the Studio). Everyone else no longer sees them.
- A Studio whose API is a newer minor version than the one this plugin was tested with is no longer reported as a warning: "Check connection"
  shows a muted note, and the panel shows at most one small muted line. Newer minor versions only add things and are accepted; a newer major
  version is still refused.
- The plugin id is now **`blyg`** (was `obsidian-blyg`). Existing early users are taken over once from the old install.

### Fixed

- The panel's **Created** and **Updated** rows for a published item now show the dates the Studio reports (they showed "—").

### Security

- A trailing dot no longer lets `localhost.`, `x.local.` or `x.internal.` pass the private-network refusal when reading other blygs.
- A Studio token that ended up inside an error text is now removed from the log.

**Needs:** Obsidian 1.13.0+, a Studio token with `owner:read owner:draft owner:publish` (30-day lifetime, kept in Obsidian's keychain).

**Known gaps:** no images, no mentions list, no reader stream, tokens renewed by hand every 30 days.
**Planned:** mentions, images, OAuth sign-in, community-plugin listing after a beta period (1.0.0).

## [0.7.0] and earlier

Released only to the author's own devices (0.0.1–0.7.0, from `obsidian-blyg`). Not documented here; the project history is private.
