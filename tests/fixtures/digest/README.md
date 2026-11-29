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

## Format (`editions/<id>.json`)

| Field | Meaning |
| --- | --- |
| `id`, `description`, `now`, `covers` | What the edition is and which situations it holds (free-text tags). |
| `posts[]` | `id`, `author`, `blyg`, `hoursAgo`, `topic` (a coarse label), `text`; optional `authorUrl`, `replyTo` (a post id in this edition), `images[]` (`src`, `alt`). |
| `gold.stories` | Connected stories, each as the ids of its posts. Must equal what `clusterPosts` makes. |
| `gold.groups[]` | Same-author related singles that should read as one group: `author`, `posts` (3 or more, one author on one blyg), `summary` (one acceptable line, at most 90 characters). |
| `gold.notGrouped[]` | Traps: `posts`, `kind` (`same-author-different-thread`, `different-author-same-topic`, `display-name-collision`), `why`. |
| `gold.sections[]` | One acceptable arrangement: `name`, `stories` (by the first post's id), `posts`. |

`tests/digest/corpus.ts` loads an edition (`loadEdition`) and turns it into reader posts (`postsOf`; `{ images: false }` gives the image-free variant of the same edition).

## Editions

| File | Holds |
| --- | --- |
| `mixed-001` | A connected story with one image, two same-author bursts, a same-author different-thread post, a same-topic different author, a display-name collision, unrelated singles. |
