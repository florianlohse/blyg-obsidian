# AGENTS.md — Blyg for Obsidian

An Obsidian plugin (TypeScript) that publishes to a Blygger blyg and reads and responds to other blygs. This file is for coding agents and contributors; people who use the plugin start at `README.md`.
One maintainer. Most work is done in cloud agent sessions and tested on an iPad or iPhone, so anything that needs a person must be doable on a phone.

## Commands

```bash
npm ci
npm run lint && npm test && npm run build   # must pass before every commit
npm run dev                                 # esbuild watch -> main.js
```

Test layers, the parity suite and the UI scenarios: `docs/TESTING.md`. Architecture and settings: `docs/ARCHITECTURE.md`. Security notes: `SECURITY.md`.

## Invariants (flag it if one needs revisiting, do not change it silently)

- **Mobile first.** `manifest.json` has `"isDesktopOnly": false`. No Node or Electron APIs in `src/` (`fs`, `path`, `os`, `child_process`, `electron`, Node `crypto`); use Web APIs and Obsidian's API. Network only through Obsidian's `requestUrl`. Lint enforces this.
- **Nothing setup-specific in code.** Repositories, branches, origins, routes, folders and caps are settings with generic defaults. A real person's values never appear in code, tests, fixtures or docs; use placeholders such as `example.com` and `your-site-repo`.
- **Secrets only in Obsidian's keychain** (`app.secretStorage`). Settings store the entry's name, never its value. Never log a token, put it in a URL, or write it to a file.
- **Fail closed.** A path that matches no route is refused. A publish that cannot be verified as safe is refused before any network call.
- **The local note changes only after the remote write succeeded.**
- **Protocol promises are permanent.** A published id is served forever, versions only go up, withdrawal is an end cap, never a delete. Test against a preview channel or a throwaway Studio, never with throwaway items on a live blyg.
- **Borrowed code keeps its licence notice** in the file header.
- **Commit identities are never a bare `<name>@users.noreply.github.com`.** GitHub reads that as the account called `<name>` (a workflow once committed as `release@…` and a stranger's account became the repository's contributor). Use `github-actions[bot]` with `41898282+github-actions[bot]@users.noreply.github.com`, or an address with the numeric id in front. `tests/invariants/commit-identity.test.ts` fails on any other identity in workflows, scripts or the history.

### Rule to enforcer

Which check fails when an invariant is broken (each claim below was checked by grep on 22 November 2026). "Prose only" means no automated check exists: review is the only guard.

| Invariant | Enforcer |
| --- | --- |
| Mobile first, no Node or Electron APIs in `src/` | Lint: `no-restricted-imports` (Node built-ins, `node:*`, `electron`) and `no-restricted-globals` (`Buffer`, `process`) for `src/**`, in `eslint.config.mjs`; `tests/meta.test.ts` pins `isDesktopOnly: false`. CI job `check` runs lint. |
| Network only through `requestUrl` | Lint: `no-restricted-globals` bans `fetch` and `XMLHttpRequest` in `src/**`; Node `http`/`https`/`net` are banned by the import rule. That `requestUrl` is used only by the one transport (`src/platform/obsidianTransport.ts`) is pinned by `tests/invariants/source-enforcers.test.ts` (a tripwire on where the call lives). |
| Secrets only in the keychain | Partly: `tests/settings.test.ts` (a `token` field never survives migration), `tests/token.test.ts` (no token in a failure message), `tests/redact.test.ts` (redacting logger); `tests/invariants/source-enforcers.test.ts` pins that only `src/platform/obsidianPorts.ts` reaches the keychain API. `tests/invariants/secrets-enforcers.test.ts` pins that a settings field that sounds like a secret (token, secret, password, api key, bearer, credential) is only ever the NAME of a keychain entry (`…SecretName`), that no default looks like a credential, that no query parameter in `src/` carries a token or key, and that a variable named `token`, `cleanToken`, `apiKey`, `secret`, `bearer` or `authToken` is interpolated into a string only after `Bearer ` or inside `redact()`. Still prose only: a secret held in a variable that is simply called `key`, and "never written to a file" beyond the lists above. |
| Fail closed | Tests, per case: `tests/core/core.test.ts` (no route match gives null), `tests/app/run.test.ts` (a note outside every route is refused, nothing sent), `tests/studio/studioonly.test.ts`. No general rule: a new route must bring its own refusal test. |
| Local note changes only after the remote write succeeded | Tests, per path: `tests/publish/services.test.ts` (stamp only after the commit landed; a failed write leaves the note untouched), `tests/publish/r2.test.ts`, `tests/studio/publish.test.ts`. A new write path needs its own test. |
| Strangers' text is not stored in the vault | Partly: `tests/invariants/source-enforcers.test.ts` lists the only files that write with `adapter.write` (the plugin's own folder) or make or change notes (`vault.create`/`process`), and fails if the digest, studio or ui modules ever call `vault.create`; it does not read what is written, so a stranger's text written to a listed file would pass. The reader's one cache lives in the plugin's own folder (`reader/<connection key>.<device>.json`, `src/app/readerStore.ts`), which is a convention, not a check. It holds the newest 400 posts and the posts of the last 3 days (at most 1200, body without Markdown), per device and per connection, about 1.9 KB a post so at most about 2.3 MB; the plugin never reads another device's file, but a vault sync may still copy the file to every device (the report line `R-store` counts files of other devices); `tests/app/readerStore.test.ts` and `tests/digest/edition-store.test.ts` pin the bounds. The two files it replaced (`reader-cache.json`, `digest-posts-<device>.json`) are read once and left in place. The one explicit exception (#254): the Daily menu's "Save headlines and links to a note" (`src/app/editionLinksEntry.ts`, text from `src/digest/linksNote.ts`) makes a new note with headlines and links, only on a tap, never when an edition opens or refreshes. |
| Nothing setup-specific in code | Only the leak scan below catches listed names; a hard-coded value that is not on the needle list passes. Otherwise prose only. |
| Leak scan | `scripts/public-scan.mjs` (tests: `tests/scripts/public-scan.test.ts`), run by CI workflow `public-guard.yml` with gitleaks; `release.yml` runs it again. |
| Switchable features go through the registry | `src/features/registry.ts` lists each feature; `tests/features/entry-points.test.ts` scans `src/` and fails when `addCommand`, `addRibbonIcon`, `registerView`, `registerEditorExtension` or `registerObsidianProtocolHandler` is called outside a registered feature module or the counted `CORE_ENTRIES` allowlist (a new core entry is added there on purpose). `tests/features/registry.test.ts` covers the accessor. Off means absent; that a gated call site also asks `features.enabled` is checked for the registered modules only. |
| A release needs your confirmed preview and green CI on the exact tree | `scripts/release-gate.mjs` in the `verify` job of `release.yml` (the publish job needs it); tests `tests/scripts/release-gate.test.ts` (each refusal, the command's exit code, the workflow wiring). `ci.yml` has no `continue-on-error`. See `docs/RELEASING.md`. |
| A release's files are attested before they are published | `attest` job of `release.yml` (the only job with `id-token`/`attestations` write, no repository code); `publish` needs it and compares the attested digest. Tests: `tests/scripts/release-gate.test.ts` ("provenance"), `tests/scripts/release-check.test.ts`. Check a release with `gh attestation verify` (`docs/RELEASING.md`). |
| The Daily's report checks stay in step with the Daily | A change to what the Daily shows, keeps, syncs or sends adds or updates a check in `src/digest/checks.ts` with a test (`tests/digest/checks.test.ts`); a check is never removed without a replacement. The checks and what they verify are in `docs/ARCHITECTURE.md`, "Digest invariants and their checks". Prose only / not verified: nothing fails when a change forgets its check, review is the guard. |
| No stranger account as contributor | `tests/git-identity.test.ts`: no tracked file and no commit may use a bare `<name>@users.noreply.github.com` address (GitHub credits it to the account `<name>`; a bare `release` one once listed an unrelated account as contributor). A bot or script identity is `github-actions[bot]` `<41898282+github-actions[bot]@users.noreply.github.com>`, or carries a numeric id. |
| File size (`src/main.ts`, `src/ui/ReaderView.ts` do not grow) | `scripts/size-caps.mjs` with caps in `scripts/size-caps.json`, run by `npm test` (`tests/scripts/size-caps.test.ts`). New logic goes into its own module; caps only go down. |

## Working here

- Branch from `main` as `claude/<topic>` (or your own name); open a pull request into `main`; never push to `main` directly.
- **Merging:** a pull request is merged only when every required check is green (`check`, `guard`, `verify`, `declares`, `ticked`, `e2e (pinned)`, `e2e (newest)`, `obsidian-smoke`, `obsidian-ui`); `obsidian-ui-newest` is advisory. Branch protection on `main` enforces the checks; nobody bypasses it.
  - **Who merges:** for now the maintainer merges. Once the maintainer has switched agent merging on for an approved work package, an agent may merge an ordinary green pull request, one at a time, on an up-to-date base.
  - **Always the maintainer's merge:** a pull request that touches `.github/**`, `scripts/release*`, `scripts/dev-gate*`, `scripts/public-scan*`, `scripts/flavour*`, `manifest.json`, `versions.json`, `package.json`, `package-lock.json` or `esbuild.config.mjs`, and every pull request titled `Release …`. An agent never writes the maintainer's `preview ok` or `newest ok` confirmations.
  - GitHub shows an agent's pushes, merges and comments under the maintainer's account, so these are rules the agent follows, not technical blocks. The one hard lock is the repository variable `PUBLIC_RELEASE_ENABLED`, which only the maintainer sets (see Releases).
- Every pull request body has two sections, checked by CI (`.github/pull_request_template.md`): `## User-facing note` (what people who use the plugin will notice, or `none`) and `## Device steps` (0 to 3 steps the maintainer does on a device, or `none: covered by tests`).
- **This repository is public: every push is a publication.** Commit messages and pull request bodies describe the code and may name plan IDs; they carry no internal reasoning, no private names and no secrets. Before you push, run the leak scan (the same one CI runs):

  ```bash
  node scripts/public-scan.mjs --tree . --commits origin/main..HEAD --history origin/main..HEAD
  ```

  CI (`public-guard.yml`) scans the files, the pull request title and body, the commit messages and what every commit added, and runs gitleaks over the files and the commits. A red scan is fixed at the cause, never by editing the scan.
- Dev builds: a merge into `main` that changes the plugin's build inputs (`scripts/dev-gate.mjs`) is also built as a dev build and published to a separate repository for testers (`dev-build.yml`). Nothing to do by hand.
- Releases: the maintainer merges the pull request "Release x.y.z"; the release workflow does the rest. `PUBLIC_RELEASE_ENABLED` stays `false` except while the maintainer releases. Do not start a release workflow by hand. See `docs/RELEASING.md` if present.
