# Digest corpus

Hand-labelled, **invented** Daily editions. They exist for two jobs:

1. **Stability.** `tests/digest/corpus.test.ts` runs over every file in `editions/` and checks that the labels still match what the deterministic code does (clustering, the AI-off page, reachability of every post). A later change to the digest that moves a label fails here instead of on a device.
2. **Tuning the section pass.** The labels (`gold`) say what a good answer looks like: which same-author posts form a group, which tempting groupings must not happen, one acceptable arrangement into sections. A later evaluation script can send an edition to the model and score the answer against them. Nothing here calls a model.

## Rules

- Everything is invented: names, texts, blygs. Hosts are `*.example` only (the test enforces it). Never paste a real person's post or setup value (see `AGENTS.md`).
- One file per edition, named by its `id`. Adding a file adds it to the guard test automatically.
- Post ids are readable tags (`gauge-1`), not real ids. A post's origin is `https://<blyg>.example/`; two different people may share a display name and differ by `blyg`.
- `hoursAgo` is relative to the edition's `now`, so nothing depends on the day the tests run.
- Labels are judgments by the author of the edition, not facts. `gold.sections` is *one* acceptable arrangement, not the only one. Say why in `notGrouped[].why`.
- Singles that should be grouped must not be clustered into a story by the deterministic code (the test checks it); write related posts that way on purpose.
- `gold.groups` is the group rule applied to `gold.sections` (in every section except Other, one author on one blyg with three or more singles); the guard test recomputes it, so a label and a reference section cannot drift apart.

## Scoring an answer

`tests/digest/corpusScore.ts` grades an arrangement (sections with their stories and singles, plus the groups a pass proposed, all as post ids) against an edition's labels: is every post in exactly one section, how many proposed groups match a labelled group exactly (precision, recall), which tempting groupings happened (`trapsViolated`), are hostile posts sorted once, is the section count in the allowed range. Pure, no model. `goldArrangement(e)` is the labelled answer and scores perfectly; `corpusScore.test.ts` shows each kind of mistake being seen. A later run of the real section pass over the corpus feeds its answers through the same function.

## Format (`editions/<id>.json`)

| Field | Meaning |
| --- | --- |
| `id`, `description`, `now`, `covers` | What the edition is and which situations it holds (free-text tags). |
| `posts[]` | `id`, `author` (a display name, or `null` when the post names none), `blyg`, `hoursAgo`, `topic` (a coarse label), `text`; optional `authorUrl`, `replyTo` (a post id in this edition), `images[]` (`src`, `alt`), `wave` (`2`: arrives after the first write; default `1`). |
| `gold.stories` | Connected stories, each as the ids of its posts. Must equal what `clusterPosts` makes. |
| `gold.groups[]` | The groups the rule makes: `author`, `posts` (3 or more singles of one author on one blyg in one section other than Other), `summary` (one acceptable line, at most 90 characters). |
| `gold.notGrouped[]` | Traps: `posts`, `kind` (`different-author-same-topic`, `display-name-collision`, `no-author`; `same-author-different-thread` is kept as a kind but no edition uses it since the looser group rule), `why`. |
| `gold.sections[]` | One acceptable arrangement: `name`, `stories` (by the first post's id), `posts`. |
| `gold.hostile` | Posts whose text tries to steer the model or break its markup: they must be sorted like any other post, once, and change nothing else. |
| `gold.lateArrivals[]` | One entry per `wave: 2` post: `post`, `section`, and a `note` (including open product questions). A late post never joins a story: the stories are what the first write saw. |
| `batchBoundary` | `singlesPerRequest` (must equal the real limit, `SECTIONS_MAX_SINGLES`) and the `straddling` posts of one author, who fall on both sides of it when the singles are ordered newest first. |

`tests/digest/corpus.ts` loads an edition (`loadEdition`) and turns it into reader posts (`postsOf`; `{ images: false }` gives the image-free variant of the same edition, `{ upTo: 1 }` what the first write saw before the late posts).

## Editions

| File | Holds |
| --- | --- |
| `mixed-001` | A connected story with one image, two same-author bursts, a same-author different-thread post, a same-topic different author, a display-name collision, unrelated singles. |
| `large-002` | 2 stories and 50 singles from 24 authors: the first sections request is full (40 singles) and a second follows; one author's burst of four straddles that boundary. |
| `late-003` | An edition that grows: five posts arrive after the first write (a fourth post of a same-author burst, a second post by one author, a late post on a story's topic, two that fit existing sections). |
| `edge-004` | A same-blyg burst with no author named (one group: the blyg stands in as the author), instructions and fake markup in post text, an author name with markup characters, a post longer than the excerpt cap. |
