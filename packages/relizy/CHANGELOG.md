# Changelog

## v2.5.0-beta.22 (2026-12-26)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.21...v2.5.0-beta.22)

### 🚀 Features

- **relizy:** Write release notes for the users of a product, and choose the changelogs the AI rewrites ([#281](https://github.com/LouisMazel/relizy/pull/281))

### 🩹 Fixes

- **relizy:** List the commits of long-lived branches and keep the order of the version groups in the changelogs ([#279](https://github.com/LouisMazel/relizy/pull/279))

### 📦 Build

- **deps:** Update oxc-parser to 0.163.0 ([#276](https://github.com/LouisMazel/relizy/pull/276))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.21 (2026-12-15)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.20...v2.5.0-beta.21)

### 🩹 Fixes

- **relizy:** Leave out the changes the AI writes nothing for, as the guidelines ask ([f1915c4](https://github.com/LouisMazel/relizy/commit/f1915c4))

  When `ai.extraGuidelines` ask to write nothing for some changes (the ones invisible to users), a change the model leaves empty is no longer replaced by its raw commit text: it is left out of the changelog and the release notes, and a `CHANGELOG.md` entry left without any change gets `templates.emptyChangelogContent`.

  The raw text is still used when the model gives no answer, an unreadable one, forgets a change, or leaves empty a change without guidelines asking it or a breaking change.

### 📦 Build

- **deps:** Update oxc-parser to 0.162.0 ([#271](https://github.com/LouisMazel/relizy/pull/271))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.20 (2026-12-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.19...v2.5.0-beta.20)

### 🩹 Fixes

- **relizy:** Publish with trusted publishing when the npm token is refused ([b7f4926](https://github.com/LouisMazel/relizy/commit/b7f4926))

  In a job with an npm token and the OIDC ID token of npm, an expired token stopped the release at its registry check, while npm and pnpm publish with trusted publishing first. The release now goes on when npm trusts the job for every package, with a warning to remove or renew the token, and fails before the bump otherwise, saying why.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.19 (2026-12-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.18...v2.5.0-beta.19)

### 🚀 Features

- **relizy:** Warn in relizy trust about release jobs without the ID token of npm ([9076158](https://github.com/LouisMazel/relizy/commit/9076158))

  npm can trust a workflow whose release job cannot get its OIDC ID token: the publish then fails in the CI. `relizy trust` and `relizy trust --dry-run` now warn about each of these jobs, with the permission to add.

### 🩹 Fixes

- **relizy:** Say why the registry refused the publish auth check ([b6e67ea](https://github.com/LouisMazel/relizy/commit/b6e67ea))

  A failed registry check said only "Failed to authenticate to package registry". It now says why: a token refused by the registry (expired or revoked, with trusted publishing as the way without token on npmjs), a login to redo, or the error of npm.

### 📦 Build

- **deps:** Update 4 maz-ui packages ([#269](https://github.com/LouisMazel/relizy/pull/269))

  - @maz-ui/icons 5.9.0-beta.4 -> 5.9.0-beta.7
  - @maz-ui/node 5.8.0-beta.1 -> 5.8.0-beta.2
  - @maz-ui/themes 5.9.0-beta.4 -> 5.9.0-beta.7
  - @maz-ui/utils 5.9.0-beta.4 -> 5.9.0-beta.7
  - maz-ui 5.9.0-beta.4 -> 5.9.0-beta.7

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.18 (2026-12-11)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.17...v2.5.0-beta.18)

### 🩹 Fixes

- **relizy:** Give the AI the message of the single commit of a pull request in a package ([#268](https://github.com/LouisMazel/relizy/pull/268))

  With `changelog.groupByPr`, when a pull request changes a package with a single commit, the AI now gets the message of this commit, not only the title of the pull request: it writes what changed in the package.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.17 (2026-12-04)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.16...v2.5.0-beta.17)

### 🚀 Features

- **relizy:** Commitlint counts the catalog entries, merge-preview --next-release ([#258](https://github.com/LouisMazel/relizy/pull/258))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.16 (2026-12-03)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.15...v2.5.0-beta.16)

### 🚀 Features

- **relizy:** Configure Codex in relizy mcp init ([4212ec2](https://github.com/LouisMazel/relizy/commit/4212ec2))

  `relizy mcp init` now registers the MCP server of Codex in `.codex/config.toml`, instead of asking you to add it by hand. Codex is offered in the question, detected from `.codex/`, and available with `relizy mcp init --targets codex`.

  Codex reads this file in the trusted projects only, and its rules from `AGENTS.md`.

### 🩹 Fixes

- **relizy:** Find the comment of a pull request beyond its first 100 comments ([a4e6e8d](https://github.com/LouisMazel/relizy/commit/a4e6e8d))

  Past 100 comments, `pr-comment` and `merge-preview` posted a duplicate instead of updating theirs.

### 📦 Build

- **deps:** Update the maz-ui packages to 5.9.0-beta.4 ([95a1e7b](https://github.com/LouisMazel/relizy/commit/95a1e7b))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.15 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.14...v2.5.0-beta.15)

### 🩹 Fixes

- **relizy:** Version comparisons in release comments and merge previews: a stable release now compares with the last stable version instead of a prerelease ([747d027](https://github.com/LouisMazel/relizy/commit/747d027))

  - A package joining an `independent` group compares with the repository release it starts at, such as `6.21.0 → 7.0.0`, not `7.0.0-beta.0 → 7.0.0`
  - A first stable release shows its version alone, marked "first stable" in the merge preview
  - Tags from a custom `templates.tagBody` are now read when finding the previous version

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.14 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.13...v2.5.0-beta.14)

### 🩹 Fixes

- **relizy:** A git hook (`pre-commit` or `commit-msg`) that refuses the release commit no longer loses a release whose packages are already published ([#253](https://github.com/LouisMazel/relizy/pull/253))

  - Once packages are published, the commit is made again without the hooks from the files relizy staged, with a warning showing what the hook said
  - With nothing published, or another cause such as signature or identity, the release fails as before; `release.noVerify` still skips the hooks from the start
  - The warning of a failed changelog formatter now says the changelogs "may not be formatted"

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.13 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.12...v2.5.0-beta.13)

No relevant changes since last release

## v2.5.0-beta.12 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.11...v2.5.0-beta.12)

### 🩹 Fixes

- **relizy:** Release checks and terminal output: `relizy release` fails before publishing when a version is already on a registry, and warnings are shown in titled boxes ([#250](https://github.com/LouisMazel/relizy/pull/250))

  - Right after the bump, `release` (dry run included) asks every registry about every version and fails with the list of the versions taken, before anything is published
  - This check is skipped with `--skip-existing-versions`, `safetyCheck: false` or `publish.safetyCheck: false`; a registry that does not answer is left to the publish
  - Warnings, details and links appear in titled boxes instead of loose lines, so they no longer break the terminal timeline and warnings are shown in full
  - When the changelog formatter fails, the warning now lists its errors, without the command; a long output is cut after 15 lines
  - In CI, a warning of several lines is a single annotation, and the end of a long error is kept

- **relizy:** Pull request comment and `FETCH_HEAD`: a missing or expired token no longer ends with "No pull request to comment", and relizy stops overwriting your `.git/FETCH_HEAD` ([#251](https://github.com/LouisMazel/relizy/pull/251))

  - When the pull request cannot be commented (missing or expired token, GitLab job token), the step says `Pull request not commented: <cause>` and carries `reason` in its data
  - The `prComment` step is then `failed` in the report and in `failed_steps`, and the `pr-comment` event is `step:failed`; the release goes on
  - The fetches of `sync` and `merge-preview` no longer write `.git/FETCH_HEAD`, so a `git pull` running at the same time no longer fails
  - The logs of the GitHub or GitLab release step show the URL of the release
  - `merge-preview` logs why a comment was not posted when the terminal is not interactive

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.11 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.10...v2.5.0-beta.11)

### 🩹 Fixes

- **relizy:** Slack messages with the Relizy credit are now posted without link previews, so Slack no longer shows the site's preview under the release, with a token or a webhook ([#249](https://github.com/LouisMazel/relizy/pull/249))

  - Slack can only turn previews off for a whole message, so the other links in these messages have no preview either
  - Messages without a credit, or using a `template`, are unchanged

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.10 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.9...v2.5.0-beta.10)

### 🩹 Fixes

- **relizy:** Release comments now go on the right pull request, and the credit in release notes is larger, with a different logo handling on private instances ([#248](https://github.com/LouisMazel/relizy/pull/248))

  - A release run by a GitLab merge request pipeline or a GitHub `pull_request` event comments that pull request; `--pr-number` still takes priority
  - A prerelease started by hand comments the open pull request of the branch; a prerelease started by a merge and stable versions still comment the merged one
  - GitHub and GitLab release notes end with a line, then "Released with" and the relizy logo and name in bold, in the size of the text
  - On private instances (GitLab self-managed, GitHub Enterprise Server), comments no longer load the relizy logo from its site; a `logo` set in `credit` stays

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.9 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.8...v2.5.0-beta.9)

### 🩹 Fixes

- **relizy:** `relizy commitlint` accepts scopes shared by several packages, prints a clean `--format json` report, and skips directories without `package.json` ([#247](https://github.com/LouisMazel/relizy/pull/247))

  - When packages share a scope (e.g. `packages/components` and `docs/components`), touching any of them satisfies `scope-matches-files`; the error lists them all, released ones first
  - `scope-required` suggests the scope of the touched package, found by its exact name
  - With `--format json`, stdout carries only the JSON and the logs go to stderr
  - A JSON report over 64 KB with errors is no longer truncated in a pipe
  - Directories matched by `monorepo.packages` without a `package.json` are skipped without printing an error

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.8 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.7...v2.5.0-beta.8)

### 🩹 Fixes

- **relizy:** AI-written changelog texts no longer leave empty backticks or parentheses when a link the author did not write is removed ([76d83ba](https://github.com/LouisMazel/relizy/commit/76d83ba))

  - A link the author did not write is removed with its punctuation; if the sentence needs it, the commit text is kept
  - A link the author wrote now stays when a comma or a period follows it

- **relizy:** Links in AI-written changelog texts are now read like the forges do: only URLs the change author wrote exactly are kept ([4ce3b2a](https://github.com/LouisMazel/relizy/commit/4ce3b2a))

  - A link is kept only when its URL is exactly the one the author wrote, whatever punctuation follows it
  - Links written another way (`www.`, `HTTPS://`, HTML, emails) are left out too
  - When the sentence needs a URL the author did not write, the raw commit text is kept
  - Code such as `list[0](item)` is no longer mistaken for a link

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.7 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.6...v2.5.0-beta.7)

### 🚀 Features

- **relizy:** Relizy credits itself, or your application, in what it commits and publishes, with new `credit` and `coAuthor` options, and `relizy social` alone now announces the last release correctly ([#246](https://github.com/LouisMazel/relizy/pull/246))

  - `credit` (on by default) adds the relizy logo and a link to PR comments, merge previews, sync pull requests, GitHub/GitLab release notes and the CI summary. Slack and Teams get a link when there is room. `CHANGELOG.md` files and tweets never have it
  - Set `credit` to `false` to remove it, or to `{ name, url, logo }` to credit another tool, such as the application running relizy
  - `coAuthor` (on by default) ends the release commit, the sync merge commit and the merge of a rejected push with `Co-authored-by: relizy[bot] <noreply@relizy.dev>`. Set it to `false` or `{ name, email }` to change it
  - `relizy social` alone now posts what the release posted, without later commits. It no longer posts nothing in `independent` mode, and with version groups it includes independent packages and uses the right root version
  - With `bump.preid` in the config, `social` and `provider-release` alone no longer fail, and a tag of something else (`deploy-2024.1.0`) is no longer taken for a release

### 🩹 Fixes

- **relizy:** The logged link of a posted tweet now uses `x.com` instead of `twitter.com` ([9cc05fa](https://github.com/LouisMazel/relizy/commit/9cc05fa))

### 🧪 Tests

- **relizy:** The link to approve staged packages now points to the npm staged packages page, ``, instead of the general npm settings page ([3abadee](https://github.com/LouisMazel/relizy/commit/3abadee))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.6 (2026-11-30)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.5...v2.5.0-beta.6)

### 🩹 Fixes

- **relizy:** `relizy trust` messages and docs now explain that a new trusted publisher becomes permanent after a first successful publish within 2 days, and otherwise expires ([77c70eb](https://github.com/LouisMazel/relizy/commit/77c70eb))

  - An expired configuration must be deleted with `npm trust revoke`, or in the package settings on npmjs.com, before `relizy trust` creates it again
  - npm does not report expiry, so an expired configuration may still show as `exists`
  - The `relizy trust` warning and the publish pre-flight warning now give these steps, instead of only telling you to run `relizy trust` again

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.5 (2026-11-30)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.4...v2.5.0-beta.5)

### 🩹 Fixes

- **relizy:** Safer release push, resume hints and `relizy trust` dry run: a refused branch no longer leaves tags on the remote, and `relizy init` detects existing release workflows like `relizy trust` ([#245](https://github.com/LouisMazel/relizy/pull/245))

  - The release commit and its tags are pushed with `git push --atomic --follow-tags`, so a protected branch refusing the commit leaves no orphan tag. Remotes without atomic push (Azure Repos) get the branch first, then the tags
  - After a refused push, the hint gives `git push && git push --follow-tags` (only `git push` with `--no-git-tag`). If merging the moved branch failed, it no longer tells to push or re-run
  - `trust({ dryRun: true })` returns `planned`, with the configurations a run would set up, or `missing` for a package not on npm, instead of `exists`
  - `relizy init` detects the workflow that already releases the same way as `relizy trust`: the action between quotes or `relizy publish`, not a lone `--dry-run`
  - The guide explains how to resume a release when the branch is protected, and the CI/CD docs now say to re-run the same commit with `--skip-existing-versions`

### 🧪 Tests

- **relizy:** Test-only fix for the release preview cache test, which needed a git identity unavailable in CI; nothing changes for users ([#244](https://github.com/LouisMazel/relizy/pull/244))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.4 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.3...v2.5.0-beta.4)

### 🩹 Fixes

- **relizy:** `provider-release` alone now creates the right release with the changelog text, and release previews run faster ([#243](https://github.com/LouisMazel/relizy/pull/243))

  - After a release, `provider-release` alone creates the release of the current version when tagged, from the previous release to its tag; before, it was empty or the next version's with `--from`
  - In `independent` mode and with version groups, `provider-release` alone only creates the versions of the last release
  - With `ai.changelog` and `ai.providerRelease` on and the same prompts, release notes reuse the version's text from `CHANGELOG.md` instead of calling the AI again
  - The AI is still called when the changelog entry is missing or raw, or when a `generate:changelog` hook changes the file
  - `mergePreview()` checks published versions in parallel, over HTTP first; `previewRelease()`, `previewChangelog()` and `commitlint()` read git refs and ranges once

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.3 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.2...v2.5.0-beta.3)

### 🚀 Features

- **relizy:** `ai.changelog` lets the AI rewrite the `CHANGELOG.md` files, with the same text reused for the GitHub/GitLab release notes; off by default ([#240](https://github.com/LouisMazel/relizy/pull/240))

  - Set `ai: { changelog: { enabled: true } }`; `onlyStable` and a per-version-group override are supported
  - `relizy changelog` gets new `--ai` and `--no-ai` flags
  - In `relizy release`, `--no-ai` turns it off, while `--ai` leaves it as configured

- **relizy:** `changelog.groupByPr` lists one changelog line per merged pull request, from its title, instead of one per commit; off by default ([#241](https://github.com/LouisMazel/relizy/pull/241))

  - Versions are still computed from all the commits, and breaking changes keep their own line
  - It applies to pull requests merged with a merge commit; the title comes from the merge commit, else the API with a token, else the commits are listed
  - Also available as the `groupByPr` option of `relizy changelog` and `relizy release`, and in version group `changelog` settings

- **relizy:** The AI can now read your code and pull request descriptions, and rewrites each changelog change on its own with a fixed format ([#242](https://github.com/LouisMazel/relizy/pull/242))

  - `ai.includeDiff` sends the code of each changelog line to the AI, with optional `exclude` and `maxSize`; off by default, and your source code goes to the AI provider
  - `ai.includePrDescription` sends pull request descriptions, when they exist; off by default and applies to every target
  - The AI rewrites each change as a one-sentence summary plus points, and relizy renders sections, scopes, references and code blocks; a change the AI skips keeps its raw text
  - Social posts start from the rewritten notes, which is cheaper; `--log-level verbose` shows what the AI receives and writes, and AI previews are no longer cut
  - A tweet keeps one highlight per version, cut on a word when too long; with `--from`, an independent package's previous version is its own

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.2 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.1...v2.5.0-beta.2)

### 🩹 Fixes

- **relizy:** Say nothing when the commit status `relizy/release` cannot be set and nobody asked for it, with `release.report.status: 'auto'` ([8cd293e](https://github.com/LouisMazel/relizy/commit/8cd293e))

  `auto` (`--report-status auto`, the default of the GitHub action) sets the commit status when it can, and says nothing without the permission. `true` keeps its warning: it was asked. Given as a flag or an option of `release()`, `auto` keeps the `true` or the `false` of the config file.

### 🧪 Tests

- **relizy:** Pin the silent default of report-status in the GitHub action ([d47645d](https://github.com/LouisMazel/relizy/commit/d47645d))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.1 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.5.0-beta.0...v2.5.0-beta.1)

### 🚀 Features

- **relizy:** Offer the stable channel as a profile in `relizy init` ([5c4593f](https://github.com/LouisMazel/relizy/commit/5c4593f))

  `relizy init` offers `stable` with the `alpha`, `beta`, `rc` and `canary` channels: `relizy release --profile stable` releases a stable version under the `latest` dist-tag, and graduates a prerelease, so every channel has a name. None is written by default, and `--yes` writes none.

- **relizy:** Follow a CI release while it runs with the commit status `relizy/release` (`release.report.status`) ([af015e6](https://github.com/LouisMazel/relizy/commit/af015e6))

  With `release.report.status` (`--report-status`, `report: { status: true }` of `release()`), `relizy release` sets the commit status `relizy/release` on the commit it releases, and updates it at each step: `running publish: Publishing the packages`, then `released 1.2.0`, `nothing to release`, `failed push: <error>` or `cancelled <step>` when the job is cancelled. The forge shows it next to the commit with a link to the run, and a program reads it with `readReleaseStatus()` of `@relizy/core`: the log of a CI job cannot be read while it runs.

  - GitHub Actions and GitLab CI only, never in dry-run nor on a pull request run.
  - Needs `statuses: write` on GitHub, a token with the `api` scope on GitLab (the job token cannot set statuses): without it, one warning with the fix, and the release goes on.
  - Off by default: without the option, a release behaves exactly as before.

- **relizy:** Tell how to resume a release that failed after publishing ([bea0930](https://github.com/LouisMazel/relizy/commit/bea0930))

  When a release fails after publishing (or staging) versions and before the end of its push, the error is followed by how to resume it, with a link to the new guide "Resume a release":

  - In CI: re-run the release from the same commit, never after new commits, with `--skip-existing-versions` ("Re-run failed jobs" in GitHub Actions).
  - On a laptop: a refused push is ended with `git push --follow-tags`; after a failed commit, restore the files of the bump before the same re-run.

  The "already exists" and "already staged" errors say it too: skipping the existing versions is only safe from the same commit, as new commits would be tagged with versions that do not contain them.

  No new option, the exit code and the report are unchanged.

- **relizy:** Grant `statuses: write` to the release workflow generated by `relizy init` ([087e64c](https://github.com/LouisMazel/relizy/commit/087e64c))

  The GitHub workflow that `relizy init` writes with the relizy action grants `statuses: write` to the release job: the action sets the commit status `relizy/release` by default, and a workflow listing its permissions has no other. A workflow that runs relizy without the action is unchanged.

### 🩹 Fixes

- **relizy:** Only print the merge preview of `--pr-number` outside its pipeline, post it with `--comment` ([e91a3c7](https://github.com/LouisMazel/relizy/commit/e91a3c7))

  Outside the pipeline of the pull request (a terminal, an app), `relizy merge-preview --pr-number 42` prints what the merge releases and posts nothing, as before 2.5: `--comment` (`comment: true` of `mergePreview()`) posts the comment, `--check` the commit status. The `mergePreview` settings of the config keep applying in the pipeline only. `posted.reason` tells when the comment was not asked.

- **relizy:** Install relizy with `relizy init` when pnpm stops on build scripts of other dependencies ([06fa650](https://github.com/LouisMazel/relizy/commit/06fa650))

  When pnpm stops the install on build scripts of other dependencies awaiting approval (`ERR_PNPM_IGNORED_BUILDS`, relizy has none), `relizy init` installs relizy without approving them (they never run), and tells to run `pnpm approve-builds`. An install that still fails undoes what it changed in the `package.json` and the lockfile, and `init` writes neither the `prepare` script nor the commit-msg hook: they ran relizy, not installed, and stopped every `pnpm install`, in the CI too, and every commit.

### 📖 Documentation

- **relizy:** Tell the AI agents to resume a failed release only from its commit, after preview_release and with the approval of the user ([aca505e](https://github.com/LouisMazel/relizy/commit/aca505e))

### 🧪 Tests

- **relizy:** Pin the comment of the pull request merged by a release, and the permission it needs ([372540e](https://github.com/LouisMazel/relizy/commit/372540e))

  The comment lists the versions, the tags, the npm and provider release links, the install command and the staged versions awaiting approval; the generated workflow only grants `pull-requests: write` when the release comments.

- **relizy:** Pin the release reports, the events, the CI output and the commit statuses touched by the release follow-up ([45f45cc](https://github.com/LouisMazel/relizy/commit/45f45cc))

  Pins, before any change: the outputs of a failed release, the events of a failed release and of a release with nothing to release, the plain CI output outside GitHub and GitLab, the wording of the "already exists" error, the requests of the merge preview status on GitHub and GitLab, and how a failed release resumes on a real repository (a failed commit leaves the bump files, a re-run of the same commit releases the same version; a refused push leaves the commit and the tag, a re-run finds nothing to release).

- **relizy:** Pin the report-status input of the GitHub action and the GitLab component, with a relizy that knows the flag or not ([e03106b](https://github.com/LouisMazel/relizy/commit/e03106b))
- **relizy:** Pin the cleanup of a release whose commit git refused, which keeps the files of the user ([427f374](https://github.com/LouisMazel/relizy/commit/427f374))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.5.0-beta.0 (2026-11-28)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.4.0...v2.5.0-beta.0)

### 🚀 Features

- **relizy:** Stage the versions on npm, approve them with one 2FA, and set up trusted publishing ([a80d3a6](https://github.com/LouisMazel/relizy/commit/a80d3a6))

  `publish.staged` uploads the versions to the npm staging area: they become installable once a maintainer approves them with one 2FA, at the end of `relizy release` or with `relizy stage`. Trusted publishing is checked before publishing, and `relizy trust` sets it up for every package from the release workflows. See the [staged publishing guide](https://relizy.dev/guide/staged-publishing).

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    publish: {
      staged: { tags: ['latest'] },
    },
  })
  ```

  ```bash
  relizy stage list
  relizy stage approve --all
  relizy trust
  ```

- **relizy:** Publish, approve and set up trust with the web 2FA of npm ([e931716](https://github.com/LouisMazel/relizy/commit/e931716))

  An npm account with a security key or a passkey validates on a page of npmjs.com: relizy opens it in the browser and goes on once validated, for the publish, the approval and `relizy trust`. A code is asked only when npm needs one. An application shows the page with `onWebAuth({ url, purpose })`.

- **relizy:** Post the merge preview of a pull request from outside its pipeline ([bdc656e](https://github.com/LouisMazel/relizy/commit/bdc656e))

  `relizy merge-preview --pr-number <number>` and `mergePreview({ prNumber })` now comment the pull/merge request from anywhere (an app, a terminal): outside a pull request pipeline, the pull request is read from the API of GitHub or GitLab (its target branch, its last commit, its title), and the comment relizy already posted on it is updated, never duplicated. The comment is only posted when HEAD is the last commit of the pull request.

  The token is the one of the config (`RELIZY_GITHUB_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN`; `RELIZY_GITLAB_TOKEN`, `GITLAB_TOKEN`, `GITLAB_API_TOKEN`), else, outside CI, the one of the logged-in GitHub CLI or, new, GitLab CLI (`glab`).

  When the pull request is not commented, the report says why in `mergePreview.posted.reason` (no token, forge unknown, pull request not found or closed, HEAD not its last commit, refused by the API) and the command warns:

  ```ts
  const report = await mergePreview({ prNumber: 7 })
  report.mergePreview?.posted // { comment: false, status: false, reason: 'the pull request #7 was not found in acme/app' }
  ```

  Inside a pull request pipeline, and without `prNumber` outside one, nothing changes.

- **relizy:** Add `relizy commitlint` to an existing commit-msg hook with `relizy init` ([96356e0](https://github.com/LouisMazel/relizy/commit/96356e0))

  When the project already has a commit-msg hook (husky, `core.hooksPath` or `.git/hooks`) that is a plain shell script, without another linter of the commit messages and without `exec` nor `exit` ending it before its last line, `relizy init` now adds `npx --no -- relizy commitlint --edit "$1"` at its end: asked in an interactive terminal (yes by default), done with `--yes`. Any other hook is kept with the warning giving the line to add, as before. `installCommitMsgHook()` gives the `added` status for it.

- **relizy:** Offer the alpha, beta, rc and canary channels as profiles in `relizy init` ([2e7ac41](https://github.com/LouisMazel/relizy/commit/2e7ac41))

  When the project publishes, `relizy init` offers to release on other channels, written as profiles of the config: `alpha`, `beta` and `rc` (prereleases under the dist-tag of the same name) and `canary` (a version of the current commit, without commit nor tag). None is chosen by default, then release with `relizy release --profile rc`.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    profiles: {
      rc: {
        description: 'Release candidate under the rc dist-tag',
        bump: { type: 'prerelease', preid: 'rc' },
        publish: { tag: 'rc' },
      },
    },
  })
  ```

### 🩹 Fixes

- **relizy:** Show the error and the warnings at the end of a command in boxes, and name the command that failed ([eac46fb](https://github.com/LouisMazel/relizy/commit/eac46fb))

  The end of a command shows what went wrong and how to go on, and its warnings, in boxes, and a failed command is named (`relizy stage approve failed`) instead of always saying `Release failed`.

- **relizy:** Announce the social step in the release preview only when it posts ([b247a39](https://github.com/LouisMazel/relizy/commit/b247a39))

  `previewRelease()` and the `preview_release` tool of the MCP server now decide the social step as `relizy release` does: with `release.social` on, the step is disabled when no platform is enabled, when the versions stay staged awaiting approval (`publish.approve: false`, or in CI), or when every enabled platform leaves out a release of prereleases (`onlyStable`). The step then gives the reason the release reports, in the new `reason` field of `PreviewStep`:

  ```ts
  const social = preview.steps.find(step => step.name === 'social')
  // { name: 'social', enabled: false, disabledBy: 'social', reason: 'no platform enabled' }
  ```

  The release itself is unchanged.

- **relizy:** Show `templates.emptyChangelogContent` in the changelog previews ([f1dc855](https://github.com/LouisMazel/relizy/commit/f1dc855))

  The changelog of a package released without commit of its own (a dependent, a package of a unified release) now holds the `emptyChangelogContent` text ("No relevant changes for this release" by default) in `previewChangelog()`, `previewRelease({ changelog: true })`, the `preview_changelog` tool of the MCP server and the merge preview, as in the `CHANGELOG.md` the release writes. Before, the previews gave only its title and its compare link. The provider releases and the social posts are unchanged.

- **relizy:** Comment the pull request merged by the release, not an open one of its branch ([96d4bed](https://github.com/LouisMazel/relizy/commit/96d4bed))

  The comment of a release made at the merge of a pull request now goes on that pull request:

  - On a push to the target branch, the pull request merged into this branch by the released commit comes first: an open pull request from the branch, such as the one syncing `main` into `develop`, no longer takes its comment.
  - In a GitHub Actions run started by the merge (`pull_request` event, `closed` action, merged), the pull request of the event is commented.

  The comment is still updated in place on a re-run, a release without pull request still skips its comment with a warning, and a release from a branch with an open pull request comments it as before.

- **relizy:** Undo the install of relizy by `relizy init` when pnpm stops on build scripts awaiting approval ([9510d7e](https://github.com/LouisMazel/relizy/commit/9510d7e))

  When pnpm refuses to finish the install of relizy because dependencies of the project have build scripts awaiting approval (`ERR_PNPM_IGNORED_BUILDS`), `relizy init` now restores the `package.json` and the `pnpm-lock.yaml` pnpm had already changed, and gives the commands to run: `pnpm approve-builds`, then the install of relizy. relizy itself has no build script. The other failures of the install are reported as before.

### 📖 Documentation

- Document staged publishing, the approval, relizy stage and relizy trust ([8a9636f](https://github.com/LouisMazel/relizy/commit/8a9636f))

  New guides on staged publishing and on moving off npm tokens before January 2027, the trusted publishing guide rewritten around relizy trust and the auth modes, the publish.staged and publish.approve options, the new flags, the stage and trust commands and APIs, the outputs, events and app flows of the staged versions.

### 📦 Build

- **deps:** Update 3 dependencies (patch and minor) ([c71b098](https://github.com/LouisMazel/relizy/commit/c71b098))

  - @clack/prompts ^1.8.1 -> ^1.9.0
  - commander ^15.0.0 -> ^15.1.0
  - vue ^3.5.44 -> ^3.5.46

### 🧪 Tests

- **relizy:** Pin the exact sibling versions of two successive canaries ([0713b25](https://github.com/LouisMazel/relizy/commit/0713b25))

  Two canaries of a dependent and of its sibling, one after the other: the dependent of each canary only accepts the canary of its sibling published by the same run, and the stable and prerelease releases keep their `workspace:^` range.

- **relizy:** Put the items of an expected output on their own lines, as the lint asks ([69ccb1c](https://github.com/LouisMazel/relizy/commit/69ccb1c))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.4.0 (2026-11-20)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0...v2.4.0)

### 🚀 Features

- **relizy:** Write the command input of the relizy action in the merge preview workflow of relizy init ([6e7455a](https://github.com/LouisMazel/relizy/commit/6e7455a))

  The workflow uses `command: merge-preview` instead of the deprecated `merge-preview: true`, and a workflow running another command of the action (`command: commitlint`) is no longer taken for the release.

- **relizy:** Fail the commits releasing several packages with the single-package rule ([77e11dc](https://github.com/LouisMazel/relizy/commit/77e11dc))
- **relizy:** Lint the title of the pull request from its merge method ([6f0cd5c](https://github.com/LouisMazel/relizy/commit/6f0cd5c))
- **relizy:** Align the merge preview with the merge method and turn its check and commitlint off by default ([c4ea39c](https://github.com/LouisMazel/relizy/commit/c4ea39c))

  `mergePreview.check` and `mergePreview.commitlint` are off by default.

### 🩹 Fixes

- **relizy:** Check the peer and dependency ranges as published, not as in the working tree ([9564afc](https://github.com/LouisMazel/relizy/commit/9564afc))

  A peer dependency added since the last release of a package no longer makes a minor of its dependency break the package. The ranges are read from its `package.json` at its last tag, and a package never released has nothing out of range. The stale peer warning of the release follows the same rule.

### 📖 Documentation

- **relizy:** Document the default of the scope-required rule ([2af9bb7](https://github.com/LouisMazel/relizy/commit/2af9bb7))

### 📦 Build

- **deps:** Update 8 of my packages ([ea7eb70](https://github.com/LouisMazel/relizy/commit/ea7eb70))

  - @maz-ui/eslint-config 5.6.0-beta.0 -> 5.6.0
  - @maz-ui/icons 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/node 5.7.0-beta.1 -> 5.7.0
  - @maz-ui/themes 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/translations 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/utils 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/vite-plugin 5.7.0-beta.7 -> 5.7.0
  - maz-ui 5.7.0-beta.7 -> 5.7.0

### 🧪 Tests

- **relizy:** Cover the default of the scope-required rule ([da692da](https://github.com/LouisMazel/relizy/commit/da692da))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.4.0-beta.1 (2026-11-19)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.4.0-beta.0...v2.4.0-beta.1)

### 🩹 Fixes

- **relizy:** Check the peer and dependency ranges as published, not as in the working tree ([9564afc](https://github.com/LouisMazel/relizy/commit/9564afc))

  A peer dependency added since the last release of a package no longer makes a minor of its dependency break the package. The ranges are read from its `package.json` at its last tag, and a package never released has nothing out of range. The stale peer warning of the release follows the same rule.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.4.0-beta.0 (2026-11-19)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0...v2.4.0-beta.0)

### 🚀 Features

- **relizy:** Write the command input of the relizy action in the merge preview workflow of relizy init ([6e7455a](https://github.com/LouisMazel/relizy/commit/6e7455a))

  The workflow uses `command: merge-preview` instead of the deprecated `merge-preview: true`, and a workflow running another command of the action (`command: commitlint`) is no longer taken for the release.

- **relizy:** Fail the commits releasing several packages with the single-package rule ([77e11dc](https://github.com/LouisMazel/relizy/commit/77e11dc))
- **relizy:** Lint the title of the pull request from its merge method ([6f0cd5c](https://github.com/LouisMazel/relizy/commit/6f0cd5c))
- **relizy:** Align the merge preview with the merge method and turn its check and commitlint off by default ([c4ea39c](https://github.com/LouisMazel/relizy/commit/c4ea39c))

  `mergePreview.check` and `mergePreview.commitlint` are off by default.

### 📖 Documentation

- **relizy:** Document the default of the scope-required rule ([2af9bb7](https://github.com/LouisMazel/relizy/commit/2af9bb7))

### 📦 Build

- **deps:** Update 8 of my packages ([ea7eb70](https://github.com/LouisMazel/relizy/commit/ea7eb70))

  - @maz-ui/eslint-config 5.6.0-beta.0 -> 5.6.0
  - @maz-ui/icons 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/node 5.7.0-beta.1 -> 5.7.0
  - @maz-ui/themes 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/translations 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/utils 5.7.0-beta.7 -> 5.7.0
  - @maz-ui/vite-plugin 5.7.0-beta.7 -> 5.7.0
  - maz-ui 5.7.0-beta.7 -> 5.7.0

### 🧪 Tests

- **relizy:** Cover the default of the scope-required rule ([da692da](https://github.com/LouisMazel/relizy/commit/da692da))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0 (2026-11-18)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.2.1...v2.3.0)

### 🚀 Features

- Install relizy with relizy init ([a34383f](https://github.com/LouisMazel/relizy/commit/a34383f))

  `relizy init` now adds relizy to the devDependencies and installs it with the package manager of the project: start with `npx relizy init`, nothing to install before.

  It also asks which AI agents to set up, defaults the registry to the one of your npm config (`.npmrc`), and its next steps list the tokens to set in `.env` to release from your machine.

- Add release profiles ([1ebdb43](https://github.com/LouisMazel/relizy/commit/1ebdb43))

  A profile is a named way of releasing (beta, canary, latest...) defined once in `profiles` and selected with `--profile <name>`, instead of flags repeated in every CI job. It sets config sections (bump, changelog, publish, release, social, prComment, ai, safetyCheck) over the config file, and the flags of the run still win: defaults, config file, profile, then options.

  The two options that only existed as flags are now config options a profile can set: `release.canary` (`--canary`) and `bump.suffix` (`--suffix`). Without a release flag, `bump.type` of the config now applies instead of always being `release`.

  `loadRelizyConfig({ profile })` and the `profile` option of every command apply a profile, `listProfiles(config)` lists them with what they change, and an unknown profile fails with the profiles available.

- Preview the release of a profile with the MCP server ([b270084](https://github.com/LouisMazel/relizy/commit/b270084))

  `preview_release` and `preview_changelog` take a `profile` argument, as `--profile`: the preview follows the options of the profile, and a canary profile previews a canary version. `get_project` lists the profiles of the config with what they set, the secrets masked.

- Expose a structured preview, progress events, the option catalog and config overlays ([2d110f8](https://github.com/LouisMazel/relizy/commit/2d110f8))

  - previewRelease and previewChangelog return the planned release as data
  - onProgress option and RELIZY_REPORTER=json (NDJSON) report the steps of the commands
  - getConfigOptions lists the config options with their types and defaults
  - config accepts an absolute path (--config, configFile, configName)
  - release and mergePreview accept config and overrides, hooks are chained

- Let an application confirm the bump plan and give the npm one-time password ([edd19c4](https://github.com/LouisMazel/relizy/commit/edd19c4))

  - onConfirm on release() and bump() validates the computed versions instead of the prompt, before anything is written: false cancels the run as a refused prompt
  - onOtp on release() and publish() gives the one-time password the registry asks for, instead of the prompt

- Give what each step did as data in the progress events ([6c8d692](https://github.com/LouisMazel/relizy/commit/6c8d692))

  - step:done and step:failed carry data typed by step: the checks, the bumped versions, the changelog entries, the published packages, the release commit and its tags, the push, the provider releases, the posts and the pull request commented
  - step:item follows the publish package by package and the posts platform by platform
  - the safety checks of the release run to the end, so each one has its status

- Expose the check of the migration from relizy 1 in the API ([30c724e](https://github.com/LouisMazel/relizy/commit/30c724e))

  checkMigration() returns what check_migration of the MCP server lists as data: each finding with its severity, its files and lines, its fix and the page of the migration guide, and the version the project upgrades from. A config that relizy 2 cannot load gives a blocking finding, with the checks that do not need the config.

- Give the merge preview as data for an application ([a7b5d2d](https://github.com/LouisMazel/relizy/commit/a7b5d2d))

  - the report of mergePreview() gives the pull request detected, the branch, each released package with its versions, reason and commits, the packages of a squash merge, the publish, and what was posted
  - the changelog option adds the changelog entries of the release, without the hooks
  - a MergePreviewError carries the report with the problems
  - with comment and check false, the preview is only computed

- **core:** Add getGitPushTarget and getPosixRelativePath ([2fbefcc](https://github.com/LouisMazel/relizy/commit/2fbefcc))

  `getGitPushTarget(cwd)` tells where `git push` pushes the current branch (its upstream, else `origin`), and `getPosixRelativePath(from, to)` gives a relative path with `/` separators on every platform.

- Tell a simulated publish and simulated posts in the step data ([b349bbc](https://github.com/LouisMazel/relizy/commit/b349bbc))

  The data of the `publish` and `social` steps have `dryRun`: in a dry run, `published` and `posted` are what the run would do. The steps document that a name can come with several steps (the three `publish` steps of `relizy publish`, the `merge-preview` steps).

- Accept the path of a config in checkMigration ([348e78a](https://github.com/LouisMazel/relizy/commit/348e78a))

  `configName` of `checkMigration()` is a name or a path relative to the project, as `--config` and the other functions of the API.

- Add --no-commitlint to relizy merge-preview ([c1aaaf5](https://github.com/LouisMazel/relizy/commit/c1aaaf5))

  `relizy merge-preview --no-commitlint` skips the lint of the commits of the pull request for a run, over `mergePreview.commitlint`. From the API: `mergePreview({ commitlint: false })`.

- **relizy:** Sync the branches after the release ([259402f](https://github.com/LouisMazel/relizy/commit/259402f))

  Right after the push, `relizy release` merges the released branch into the branches of the rules whose `from` matches it (a name or a glob such as `release/*`), with a push or a pull request (`mode: 'pull-request'`). The releases of the other branches and the canaries sync nothing, and a conflict never fails the release.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    sync: {
      rules: [{ from: 'main', to: ['develop'] }],
    },
  })
  ```

  `relizy sync` syncs the branches alone, `--sync <branch...>` and `--no-sync` change the sync for one run. See [Branch Sync](https://relizy.dev/guide/branch-sync).

- **relizy:** Add includeDepsCommits to keep the chore(deps) commits ([b864aa7](https://github.com/LouisMazel/relizy/commit/b864aa7))

  The `chore(deps)` commits, the dependency updates of Renovate or Dependabot, are left out of the release by default. `includeDepsCommits: true` keeps them like the other `chore` commits: listed in the changelogs, and bumping when `chore` has a `semver`.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    includeDepsCommits: true,
  })
  ```

- **relizy:** Add the recreate mode to the PR comments ([2354778](https://github.com/LouisMazel/relizy/commit/2354778))

  With `prComment.mode: 'recreate'`, Relizy posts a new comment on the pull request, then deletes its previous one: the pull request keeps a single Relizy comment, always at the bottom of the conversation instead of hidden among the collapsed comments. The merge preview follows it too.

  `--pr-comment-mode <mode>` overrides the mode for a run, on `relizy release`, `relizy pr-comment` and `relizy merge-preview`.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    prComment: {
      mode: 'recreate',
    },
  })
  ```

### 🩹 Fixes

- Detect the repository of an SSH remote in GitLab subgroups ([7c571d6](https://github.com/LouisMazel/relizy/commit/7c571d6))

  An `origin` remote like `git@gitlab.example.com:group/sub/project.git` is now read with its whole path: the compare links of the changelog and the merge request comments work without `repo` in the config.

  relizy warns when the `repository` field of `package.json` or the `origin` remote is found but cannot be read, instead of producing `https://undefined/...` links silently.

- Ask which AI agents to set up in relizy mcp init ([1c2e775](https://github.com/LouisMazel/relizy/commit/1c2e775))

  - In a terminal, `relizy mcp init` asks which AI agents to set up, the detected ones checked
  - `--targets` with an agent other than Claude Code also writes the rules in `AGENTS.md`, read by Codex, Cline and Zed
  - The output tells what changed for which agents, then the next steps

- Show the whole error of a failed release ([f836652](https://github.com/LouisMazel/relizy/commit/f836652))

  - The PR comment and the summary of the CI job give the step where the release stopped and its whole error, without the versions it did not release
  - They still list what already left the machine: the published packages, the pushed commit
  - The error of a hook names it: `before:publish hook failed: ...`

- Leave the skipped steps out of the markdown summary ([43f7990](https://github.com/LouisMazel/relizy/commit/43f7990))

  The comment of the pull request, the summary of the GitHub Actions run and `release.report.markdown` only list the steps that ran: a project that only versions no longer gets a table of skipped steps. The terminal still shows them.

- **relizy:** Apply bump.type of the config when the CLI gets no release type flag ([4e3ea91](https://github.com/LouisMazel/relizy/commit/4e3ea91))

  Without `--major`, `--minor`, `--prerelease`... the CLI no longer forces the `release` type: `bump.type` of the config, or of the profile, applies, as it already did through the API. A flag still wins over it.

  Impact: a config that sets `bump.type` to something else than `release` now releases that type on every `relizy release` and `relizy bump` without flag, and `release-type: auto` of the GitHub Action and of the GitLab component no longer follows the commits alone when the config sets a type. Remove `bump.type` from the config (or put it in a profile) to get the bump computed from the commits again.

- Mask the secrets of the profiles listed by listProfiles ([7d866ee](https://github.com/LouisMazel/relizy/commit/7d866ee))

  `listProfiles()` returned the tokens, API keys and webhook URLs a profile sets (`social.slack.credentials.token`, `social.twitter.credentials`, the keys of `ai.providers`) in clear in `options` and `settings`: they are now masked as in the debug logs of the config, so an app can show the profiles safely.

- Check the options of each section of a profile ([7bc3ea4](https://github.com/LouisMazel/relizy/commit/7bc3ea4))

  A profile only checked that it set known sections (`bump`, `publish`, `release`...). The options inside them are now checked too: an unknown one (`bump: { typo: 'beta' }`) is a warning naming the options of the section, and an invalid value (`bump: { type: 'beta' }`, `release: { canary: 'yes' }`) fails to load the config with the values expected.

- Take the preid and the dist-tag of a canary from a canary profile only ([071f22a](https://github.com/LouisMazel/relizy/commit/071f22a))

  `relizy release --profile beta --canary` published the canary with the preid and under the dist-tag of `beta`. A canary now takes the `bump.preid` and the `publish.tag` of its profile only when the profile is a canary one (it sets `release.canary`), else `canary` as without profile; `--preid` and `--tag` still win.

- Resolve release.canary to false by default ([377e41d](https://github.com/LouisMazel/relizy/commit/377e41d))

  `release.canary` was the only release step without a default in the resolved config, while the docs announce `false`: it is now `false` unless a profile or `--canary` turns it on.

- Keep the options of the run as set by the user when a profile is applied ([9580591](https://github.com/LouisMazel/relizy/commit/9580591))

  With a profile, the options of the run are merged after it, outside of the layers of the config file: they no longer counted as set by the user (`isSetInUserConfig`), e.g. the `commitlint` option given to the API was not seen by the merge preview. They count again, with the sections the profile sets, also when a profile is applied to a config already resolved.

- Report the canary of a merge preview ([0adedf7](https://github.com/LouisMazel/relizy/commit/0adedf7))

  The report of `relizy merge-preview` always said `canary: false`: with a canary profile, the preview computes a canary version and the report now says `canary: true`.

- Load a config importing relizy from a project that does not install it ([52bbfb9](https://github.com/LouisMazel/relizy/commit/52bbfb9))

  A config importing relizy (`import { defineConfig } from "relizy"`) gets the running relizy, so it loads when relizy is installed elsewhere and run by an application. The packages also export a default condition, for the loaders resolving with require.

- Count only the overrides with a value as set by the user with a profile or hooks ([a2da3b1](https://github.com/LouisMazel/relizy/commit/a2da3b1))
- Keep what each run records apart when an application runs several at once ([10505e0](https://github.com/LouisMazel/relizy/commit/10505e0))

  The data of the steps, the links and AI rewrites of a release and the files a release restores live in the state of the run (`runWithEvents`), shared with the commands it runs: two runs of an application at the same time never mix them.

- Never let an async event listener give an unhandled rejection ([d93513a](https://github.com/LouisMazel/relizy/commit/d93513a))

  A listener of the events can be async (`void | Promise<void>`): it is not awaited, and its rejection is ignored as a throw.

- Name the step of the link events as the other events ([3080106](https://github.com/LouisMazel/relizy/commit/3080106))

  The `step` of a `link` event is `provider-release` and `pr-comment`, as the other events and the hooks name them (the report of the release keeps its own names).

- Capture the logs per call and keep the log level of the application ([e1ba197](https://github.com/LouisMazel/relizy/commit/e1ba197))

  The previews, the MCP server, the output of the CLI and `RELIZY_REPORTER=json` route the logs through one capture: two previews running at the same time each get their own warnings. `previewRelease()`, `previewChangelog()` and `checkMigration()` put the level of the logger back once done, and the previews follow the `logLevel` of the overrides.

- Give the full hash of the commits of the release preview ([ffcd990](https://github.com/LouisMazel/relizy/commit/ffcd990))

  `PreviewCommit.hash` is the full hash of the commit (it was the short one), `shortHash` the short one. The squash commit simulated by a merge preview has no hash.

- Cancel the publish when the application gives no one-time password ([43a1d20](https://github.com/LouisMazel/relizy/commit/43a1d20))

  `onOtp` can answer with a string or a promise. An empty password (or none) cancels the publish with a `RelizyCancelError` instead of a failed publish of the registry; the packages published before stay published.

- Fail at once instead of prompting with RELIZY_REPORTER=json ([b078375](https://github.com/LouisMazel/relizy/commit/b078375))

  Stdout only carries the events: `relizy release` and `relizy bump` without `--yes` nor `onConfirm` fail before computing anything, as without a terminal, and any other prompt (a one-time password) fails with what to do instead of writing in the events.

- Rewrite only relizy and its exported subpaths in a config ([feffbdc](https://github.com/LouisMazel/relizy/commit/feffbdc))

  A config importing `relizy` gets the running relizy, and `relizy/cli` its bin: the other imports are left as they are. Without the running relizy or its build (relizy bundled in another program), the config gets the relizy of the project.

- Tell the real reason of a skipped step ([3773054](https://github.com/LouisMazel/relizy/commit/3773054))

  A skipped step (`step:skipped`, the skipped safety checks) tells the flag of the run (`--no-social`), canary mode (`canary`), or the option of the config or the profile (`release.social: false`), instead of a flag that was not passed.

- Leave the tag out of the bump plan of relizy bump ([475d063](https://github.com/LouisMazel/relizy/commit/475d063))

  `relizy bump` creates no tag: the packages of its `ConfirmPlan` have none, as a release without its release commit or `release.gitTag`.

- Mask the secrets of the defaults of the config options ([c27892e](https://github.com/LouisMazel/relizy/commit/c27892e))

  A default of `getConfigOptions()` read from the environment (a token, a webhook) is masked as `redactSecrets` of `@relizy/core` does, at its place in the config.

- **relizy:** Refuse a profile over a config resolved with another one ([4c54972](https://github.com/LouisMazel/relizy/commit/4c54972))
- **relizy:** Pin the workspace dependencies of a canary to the exact version ([5478ed8](https://github.com/LouisMazel/relizy/commit/5478ed8))

  A canary published `^2.3.0-0.canary-<sha>` ranges for its workspace dependencies, which also match older canaries (the sha compares as text), so installing a canary could pull an older canary of its dependencies. The workspace ranges of a canary are now published as the exact version, and restored after the release.

- Keep the versions of the markdown report title as code ([7c8be3b](https://github.com/LouisMazel/relizy/commit/7c8be3b))

  GitLab turned the sha of a canary version in the title of the release comment into a link to the commit, shown with its own short sha (`3.1.0-0.canary-407629b8` instead of `3.1.0-0.canary-407629b`). The versions of the title are now written as code, as in the tables of the packages.

- Stop failing the merge preview on the commitlint of the commits ([89062e3](https://github.com/LouisMazel/relizy/commit/89062e3))

  The commits of the pull request failing the commitlint of the project no longer fail the merge preview: `relizy release` does not lint the commits, so `feat: 3.1.0` still releases a feature. They are warnings, in a "Commits not following the commit convention" section of the comment and of the terminal, and in `mergePreview.commitlint` of the report.

  `mergePreview.check` now defaults to `auto`: the commit status `relizy/merge-preview` is only set on GitHub. On GitLab, the failed job already fails the pipeline: set `check: true` to keep the status there.

- **relizy:** List the commits outside every package in the root changelog again ([2744245](https://github.com/LouisMazel/relizy/commit/2744245))

  Since 2.1.0, the root changelog of a `unified` or `selective` monorepo only listed the commits of the released packages: a commit changing only the CI, the scripts or the lockfile was left out. It is listed again, and still releases nothing.

  The commits of the ignored and private packages, and of the other version groups, stay out of the root changelog.

### 💅 Refactors

- Share isPlainObject between the config and the profiles ([716c9e4](https://github.com/LouisMazel/relizy/commit/716c9e4))
- Build the preview tools of the MCP server on previewRelease and previewChangelog ([b4e8ad7](https://github.com/LouisMazel/relizy/commit/b4e8ad7))

  `preview_release` and `preview_changelog` render the data of `previewRelease()` and `previewChangelog()`: one computation of the release for the API and the agents. The tools of the server import the package sets from their module.

- Give the command run to the output of the CLI ([fcf35dd](https://github.com/LouisMazel/relizy/commit/fcf35dd))

  `createCommandUi` takes the command run (`release`, `merge-preview`) instead of reading it from the title shown, for `command:start` and the prompts.

- Use the push target and the relative paths of @relizy/core ([42623c4](https://github.com/LouisMazel/relizy/commit/42623c4))

  The data of the push step reads `getGitPushTarget`, and the relative paths of relizy go through `getPosixRelativePath`.

### 📖 Documentation

- Document the answers of an application, the step names and the report of the merge preview ([b526d3e](https://github.com/LouisMazel/relizy/commit/b526d3e))

  An error thrown by `onConfirm` fails the run (a `RelizyCancelError` cancels it), and `onConfirm` is not called with `bump.yes`. The docs of the API tell the empty password of `onOtp`, the `dryRun` of the step data, the `merge-preview` steps, the full hash of `PreviewCommit`, the reasons of a skipped step, the config path of `checkMigration`, the relizy a config gets, `pullRequest` and `pullRequestDetails`, and the report written by a merge preview only computed.

- **relizy:** Document the sections a profile can set ([1f34b75](https://github.com/LouisMazel/relizy/commit/1f34b75))
- **relizy:** Document the types of the events, the steps and the merge preview ([447fa14](https://github.com/LouisMazel/relizy/commit/447fa14))

### 📦 Build

- **core:** Upgrade @maz-ui/node to 5.7.0-beta.0 ([c98f13d](https://github.com/LouisMazel/relizy/commit/c98f13d))
- **deps:** Update 6 of my packages ([a2506c5](https://github.com/LouisMazel/relizy/commit/a2506c5))

  - @maz-ui/eslint-config ^5.4.0 -> ^5.5.0
  - @maz-ui/icons ^5.5.0 -> ^5.6.0
  - @maz-ui/themes ^5.5.0 -> ^5.6.0
  - @maz-ui/translations ^5.5.0 -> ^5.6.0
  - @maz-ui/utils ^5.5.0 -> ^5.6.0
  - maz-ui ^5.5.0 -> ^5.6.0

- **deps:** Update the maz-ui packages to 5.7.0-beta ([28a46bf](https://github.com/LouisMazel/relizy/commit/28a46bf))

### 🌊 Types

- Export the ProfileOptions type of the profiles ([36e80ef](https://github.com/LouisMazel/relizy/commit/36e80ef))

### 🧪 Tests

- Cover the errors of the command hooks ([4700ea2](https://github.com/LouisMazel/relizy/commit/4700ea2))
- **relizy:** Cover the release preview of unified and grouped monorepos ([abc8f05](https://github.com/LouisMazel/relizy/commit/abc8f05))
- Expect the canary preid when releasing a canary with a profile ([730a6fe](https://github.com/LouisMazel/relizy/commit/730a6fe))
- Cover an onConfirm that throws and bump.yes in the config ([46bb757](https://github.com/LouisMazel/relizy/commit/46bb757))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.7 (2026-11-18)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.6...v2.3.0-beta.7)

### 🚀 Features

- **relizy:** Add the recreate mode to the PR comments ([2354778](https://github.com/LouisMazel/relizy/commit/2354778))

  With `prComment.mode: 'recreate'`, Relizy posts a new comment on the pull request, then deletes its previous one: the pull request keeps a single Relizy comment, always at the bottom of the conversation instead of hidden among the collapsed comments. The merge preview follows it too.

  `--pr-comment-mode <mode>` overrides the mode for a run, on `relizy release`, `relizy pr-comment` and `relizy merge-preview`.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    prComment: {
      mode: 'recreate',
    },
  })
  ```

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.6 (2026-11-18)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.5...v2.3.0-beta.6)

### 🚀 Features

- **relizy:** Add includeDepsCommits to keep the chore(deps) commits ([b864aa7](https://github.com/LouisMazel/relizy/commit/b864aa7))

  The `chore(deps)` commits, the dependency updates of Renovate or Dependabot, are left out of the release by default. `includeDepsCommits: true` keeps them like the other `chore` commits: listed in the changelogs, and bumping when `chore` has a `semver`.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    includeDepsCommits: true,
  })
  ```

### 🩹 Fixes

- **relizy:** List the commits outside every package in the root changelog again ([2744245](https://github.com/LouisMazel/relizy/commit/2744245))

  Since 2.1.0, the root changelog of a `unified` or `selective` monorepo only listed the commits of the released packages: a commit changing only the CI, the scripts or the lockfile was left out. It is listed again, and still releases nothing.

  The commits of the ignored and private packages, and of the other version groups, stay out of the root changelog.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.5 (2026-11-17)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.4...v2.3.0-beta.5)

### 🚀 Features

- **relizy:** Sync the branches after the release ([259402f](https://github.com/LouisMazel/relizy/commit/259402f))

  Right after the push, `relizy release` merges the released branch into the branches of the rules whose `from` matches it (a name or a glob such as `release/*`), with a push or a pull request (`mode: 'pull-request'`). The releases of the other branches and the canaries sync nothing, and a conflict never fails the release.

  ```ts
  import { defineConfig } from 'relizy'

  export default defineConfig({
    sync: {
      rules: [{ from: 'main', to: ['develop'] }],
    },
  })
  ```

  `relizy sync` syncs the branches alone, `--sync <branch...>` and `--no-sync` change the sync for one run. See [Branch Sync](https://relizy.dev/guide/branch-sync).

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.4 (2026-11-17)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.3...v2.3.0-beta.4)

### 🚀 Features

- Add --no-commitlint to relizy merge-preview ([c1aaaf5](https://github.com/LouisMazel/relizy/commit/c1aaaf5))

  `relizy merge-preview --no-commitlint` skips the lint of the commits of the pull request for a run, over `mergePreview.commitlint`. From the API: `mergePreview({ commitlint: false })`.

### 🩹 Fixes

- Stop failing the merge preview on the commitlint of the commits ([89062e3](https://github.com/LouisMazel/relizy/commit/89062e3))

  The commits of the pull request failing the commitlint of the project no longer fail the merge preview: `relizy release` does not lint the commits, so `feat: 3.1.0` still releases a feature. They are warnings, in a "Commits not following the commit convention" section of the comment and of the terminal, and in `mergePreview.commitlint` of the report.

  `mergePreview.check` now defaults to `auto`: the commit status `relizy/merge-preview` is only set on GitHub. On GitLab, the failed job already fails the pipeline: set `check: true` to keep the status there.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.3 (2026-11-17)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.2...v2.3.0-beta.3)

### 🩹 Fixes

- Keep the versions of the markdown report title as code ([7c8be3b](https://github.com/LouisMazel/relizy/commit/7c8be3b))

  GitLab turned the sha of a canary version in the title of the release comment into a link to the commit, shown with its own short sha (`3.1.0-0.canary-407629b8` instead of `3.1.0-0.canary-407629b`). The versions of the title are now written as code, as in the tables of the packages.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.2 (2026-11-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.1...v2.3.0-beta.2)

### 🩹 Fixes

- **relizy:** Pin the workspace dependencies of a canary to the exact version ([5478ed8](https://github.com/LouisMazel/relizy/commit/5478ed8))

  A canary published `^2.3.0-0.canary-<sha>` ranges for its workspace dependencies, which also match older canaries (the sha compares as text), so installing a canary could pull an older canary of its dependencies. The workspace ranges of a canary are now published as the exact version, and restored after the release.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.1 (2026-11-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.3.0-beta.0...v2.3.0-beta.1)

### 🚀 Features

- Add release profiles ([1ebdb43](https://github.com/LouisMazel/relizy/commit/1ebdb43))

  A profile is a named way of releasing (beta, canary, latest...) defined once in `profiles` and selected with `--profile <name>`, instead of flags repeated in every CI job. It sets config sections (bump, changelog, publish, release, social, prComment, ai, safetyCheck) over the config file, and the flags of the run still win: defaults, config file, profile, then options.

  The two options that only existed as flags are now config options a profile can set: `release.canary` (`--canary`) and `bump.suffix` (`--suffix`). Without a release flag, `bump.type` of the config now applies instead of always being `release`.

  `loadRelizyConfig({ profile })` and the `profile` option of every command apply a profile, `listProfiles(config)` lists them with what they change, and an unknown profile fails with the profiles available.

- Preview the release of a profile with the MCP server ([b270084](https://github.com/LouisMazel/relizy/commit/b270084))

  `preview_release` and `preview_changelog` take a `profile` argument, as `--profile`: the preview follows the options of the profile, and a canary profile previews a canary version. `get_project` lists the profiles of the config with what they set, the secrets masked.

- Expose a structured preview, progress events, the option catalog and config overlays ([2d110f8](https://github.com/LouisMazel/relizy/commit/2d110f8))

  - previewRelease and previewChangelog return the planned release as data
  - onProgress option and RELIZY_REPORTER=json (NDJSON) report the steps of the commands
  - getConfigOptions lists the config options with their types and defaults
  - config accepts an absolute path (--config, configFile, configName)
  - release and mergePreview accept config and overrides, hooks are chained

- Let an application confirm the bump plan and give the npm one-time password ([edd19c4](https://github.com/LouisMazel/relizy/commit/edd19c4))

  - onConfirm on release() and bump() validates the computed versions instead of the prompt, before anything is written: false cancels the run as a refused prompt
  - onOtp on release() and publish() gives the one-time password the registry asks for, instead of the prompt

- Give what each step did as data in the progress events ([6c8d692](https://github.com/LouisMazel/relizy/commit/6c8d692))

  - step:done and step:failed carry data typed by step: the checks, the bumped versions, the changelog entries, the published packages, the release commit and its tags, the push, the provider releases, the posts and the pull request commented
  - step:item follows the publish package by package and the posts platform by platform
  - the safety checks of the release run to the end, so each one has its status

- Expose the check of the migration from relizy 1 in the API ([30c724e](https://github.com/LouisMazel/relizy/commit/30c724e))

  checkMigration() returns what check_migration of the MCP server lists as data: each finding with its severity, its files and lines, its fix and the page of the migration guide, and the version the project upgrades from. A config that relizy 2 cannot load gives a blocking finding, with the checks that do not need the config.

- Give the merge preview as data for an application ([a7b5d2d](https://github.com/LouisMazel/relizy/commit/a7b5d2d))

  - the report of mergePreview() gives the pull request detected, the branch, each released package with its versions, reason and commits, the packages of a squash merge, the publish, and what was posted
  - the changelog option adds the changelog entries of the release, without the hooks
  - a MergePreviewError carries the report with the problems
  - with comment and check false, the preview is only computed

- **core:** Add getGitPushTarget and getPosixRelativePath ([2fbefcc](https://github.com/LouisMazel/relizy/commit/2fbefcc))

  `getGitPushTarget(cwd)` tells where `git push` pushes the current branch (its upstream, else `origin`), and `getPosixRelativePath(from, to)` gives a relative path with `/` separators on every platform.

- Tell a simulated publish and simulated posts in the step data ([b349bbc](https://github.com/LouisMazel/relizy/commit/b349bbc))

  The data of the `publish` and `social` steps have `dryRun`: in a dry run, `published` and `posted` are what the run would do. The steps document that a name can come with several steps (the three `publish` steps of `relizy publish`, the `merge-preview` steps).

- Accept the path of a config in checkMigration ([348e78a](https://github.com/LouisMazel/relizy/commit/348e78a))

  `configName` of `checkMigration()` is a name or a path relative to the project, as `--config` and the other functions of the API.

### 🩹 Fixes

- Leave the skipped steps out of the markdown summary ([43f7990](https://github.com/LouisMazel/relizy/commit/43f7990))

  The comment of the pull request, the summary of the GitHub Actions run and `release.report.markdown` only list the steps that ran: a project that only versions no longer gets a table of skipped steps. The terminal still shows them.

- **relizy:** Apply bump.type of the config when the CLI gets no release type flag ([4e3ea91](https://github.com/LouisMazel/relizy/commit/4e3ea91))

  Without `--major`, `--minor`, `--prerelease`... the CLI no longer forces the `release` type: `bump.type` of the config, or of the profile, applies, as it already did through the API. A flag still wins over it.

  Impact: a config that sets `bump.type` to something else than `release` now releases that type on every `relizy release` and `relizy bump` without flag, and `release-type: auto` of the GitHub Action and of the GitLab component no longer follows the commits alone when the config sets a type. Remove `bump.type` from the config (or put it in a profile) to get the bump computed from the commits again.

- Mask the secrets of the profiles listed by listProfiles ([7d866ee](https://github.com/LouisMazel/relizy/commit/7d866ee))

  `listProfiles()` returned the tokens, API keys and webhook URLs a profile sets (`social.slack.credentials.token`, `social.twitter.credentials`, the keys of `ai.providers`) in clear in `options` and `settings`: they are now masked as in the debug logs of the config, so an app can show the profiles safely.

- Check the options of each section of a profile ([7bc3ea4](https://github.com/LouisMazel/relizy/commit/7bc3ea4))

  A profile only checked that it set known sections (`bump`, `publish`, `release`...). The options inside them are now checked too: an unknown one (`bump: { typo: 'beta' }`) is a warning naming the options of the section, and an invalid value (`bump: { type: 'beta' }`, `release: { canary: 'yes' }`) fails to load the config with the values expected.

- Take the preid and the dist-tag of a canary from a canary profile only ([071f22a](https://github.com/LouisMazel/relizy/commit/071f22a))

  `relizy release --profile beta --canary` published the canary with the preid and under the dist-tag of `beta`. A canary now takes the `bump.preid` and the `publish.tag` of its profile only when the profile is a canary one (it sets `release.canary`), else `canary` as without profile; `--preid` and `--tag` still win.

- Resolve release.canary to false by default ([377e41d](https://github.com/LouisMazel/relizy/commit/377e41d))

  `release.canary` was the only release step without a default in the resolved config, while the docs announce `false`: it is now `false` unless a profile or `--canary` turns it on.

- Keep the options of the run as set by the user when a profile is applied ([9580591](https://github.com/LouisMazel/relizy/commit/9580591))

  With a profile, the options of the run are merged after it, outside of the layers of the config file: they no longer counted as set by the user (`isSetInUserConfig`), e.g. the `commitlint` option given to the API was not seen by the merge preview. They count again, with the sections the profile sets, also when a profile is applied to a config already resolved.

- Report the canary of a merge preview ([0adedf7](https://github.com/LouisMazel/relizy/commit/0adedf7))

  The report of `relizy merge-preview` always said `canary: false`: with a canary profile, the preview computes a canary version and the report now says `canary: true`.

- Load a config importing relizy from a project that does not install it ([52bbfb9](https://github.com/LouisMazel/relizy/commit/52bbfb9))

  A config importing relizy (`import { defineConfig } from "relizy"`) gets the running relizy, so it loads when relizy is installed elsewhere and run by an application. The packages also export a default condition, for the loaders resolving with require.

- Count only the overrides with a value as set by the user with a profile or hooks ([a2da3b1](https://github.com/LouisMazel/relizy/commit/a2da3b1))
- Keep what each run records apart when an application runs several at once ([10505e0](https://github.com/LouisMazel/relizy/commit/10505e0))

  The data of the steps, the links and AI rewrites of a release and the files a release restores live in the state of the run (`runWithEvents`), shared with the commands it runs: two runs of an application at the same time never mix them.

- Never let an async event listener give an unhandled rejection ([d93513a](https://github.com/LouisMazel/relizy/commit/d93513a))

  A listener of the events can be async (`void | Promise<void>`): it is not awaited, and its rejection is ignored as a throw.

- Name the step of the link events as the other events ([3080106](https://github.com/LouisMazel/relizy/commit/3080106))

  The `step` of a `link` event is `provider-release` and `pr-comment`, as the other events and the hooks name them (the report of the release keeps its own names).

- Capture the logs per call and keep the log level of the application ([e1ba197](https://github.com/LouisMazel/relizy/commit/e1ba197))

  The previews, the MCP server, the output of the CLI and `RELIZY_REPORTER=json` route the logs through one capture: two previews running at the same time each get their own warnings. `previewRelease()`, `previewChangelog()` and `checkMigration()` put the level of the logger back once done, and the previews follow the `logLevel` of the overrides.

- Give the full hash of the commits of the release preview ([ffcd990](https://github.com/LouisMazel/relizy/commit/ffcd990))

  `PreviewCommit.hash` is the full hash of the commit (it was the short one), `shortHash` the short one. The squash commit simulated by a merge preview has no hash.

- Cancel the publish when the application gives no one-time password ([43a1d20](https://github.com/LouisMazel/relizy/commit/43a1d20))

  `onOtp` can answer with a string or a promise. An empty password (or none) cancels the publish with a `RelizyCancelError` instead of a failed publish of the registry; the packages published before stay published.

- Fail at once instead of prompting with RELIZY_REPORTER=json ([b078375](https://github.com/LouisMazel/relizy/commit/b078375))

  Stdout only carries the events: `relizy release` and `relizy bump` without `--yes` nor `onConfirm` fail before computing anything, as without a terminal, and any other prompt (a one-time password) fails with what to do instead of writing in the events.

- Rewrite only relizy and its exported subpaths in a config ([feffbdc](https://github.com/LouisMazel/relizy/commit/feffbdc))

  A config importing `relizy` gets the running relizy, and `relizy/cli` its bin: the other imports are left as they are. Without the running relizy or its build (relizy bundled in another program), the config gets the relizy of the project.

- Tell the real reason of a skipped step ([3773054](https://github.com/LouisMazel/relizy/commit/3773054))

  A skipped step (`step:skipped`, the skipped safety checks) tells the flag of the run (`--no-social`), canary mode (`canary`), or the option of the config or the profile (`release.social: false`), instead of a flag that was not passed.

- Leave the tag out of the bump plan of relizy bump ([475d063](https://github.com/LouisMazel/relizy/commit/475d063))

  `relizy bump` creates no tag: the packages of its `ConfirmPlan` have none, as a release without its release commit or `release.gitTag`.

- Mask the secrets of the defaults of the config options ([c27892e](https://github.com/LouisMazel/relizy/commit/c27892e))

  A default of `getConfigOptions()` read from the environment (a token, a webhook) is masked as `redactSecrets` of `@relizy/core` does, at its place in the config.

- **relizy:** Refuse a profile over a config resolved with another one ([4c54972](https://github.com/LouisMazel/relizy/commit/4c54972))

### 💅 Refactors

- Share isPlainObject between the config and the profiles ([716c9e4](https://github.com/LouisMazel/relizy/commit/716c9e4))
- Build the preview tools of the MCP server on previewRelease and previewChangelog ([b4e8ad7](https://github.com/LouisMazel/relizy/commit/b4e8ad7))

  `preview_release` and `preview_changelog` render the data of `previewRelease()` and `previewChangelog()`: one computation of the release for the API and the agents. The tools of the server import the package sets from their module.

- Give the command run to the output of the CLI ([fcf35dd](https://github.com/LouisMazel/relizy/commit/fcf35dd))

  `createCommandUi` takes the command run (`release`, `merge-preview`) instead of reading it from the title shown, for `command:start` and the prompts.

- Use the push target and the relative paths of @relizy/core ([42623c4](https://github.com/LouisMazel/relizy/commit/42623c4))

  The data of the push step reads `getGitPushTarget`, and the relative paths of relizy go through `getPosixRelativePath`.

### 📖 Documentation

- Document the answers of an application, the step names and the report of the merge preview ([b526d3e](https://github.com/LouisMazel/relizy/commit/b526d3e))

  An error thrown by `onConfirm` fails the run (a `RelizyCancelError` cancels it), and `onConfirm` is not called with `bump.yes`. The docs of the API tell the empty password of `onOtp`, the `dryRun` of the step data, the `merge-preview` steps, the full hash of `PreviewCommit`, the reasons of a skipped step, the config path of `checkMigration`, the relizy a config gets, `pullRequest` and `pullRequestDetails`, and the report written by a merge preview only computed.

- **relizy:** Document the sections a profile can set ([1f34b75](https://github.com/LouisMazel/relizy/commit/1f34b75))
- **relizy:** Document the types of the events, the steps and the merge preview ([447fa14](https://github.com/LouisMazel/relizy/commit/447fa14))

### 📦 Build

- **deps:** Update 6 of my packages ([a2506c5](https://github.com/LouisMazel/relizy/commit/a2506c5))

  - @maz-ui/eslint-config ^5.4.0 -> ^5.5.0
  - @maz-ui/icons ^5.5.0 -> ^5.6.0
  - @maz-ui/themes ^5.5.0 -> ^5.6.0
  - @maz-ui/translations ^5.5.0 -> ^5.6.0
  - @maz-ui/utils ^5.5.0 -> ^5.6.0
  - maz-ui ^5.5.0 -> ^5.6.0

### 🌊 Types

- Export the ProfileOptions type of the profiles ([36e80ef](https://github.com/LouisMazel/relizy/commit/36e80ef))

### 🧪 Tests

- Cover the errors of the command hooks ([4700ea2](https://github.com/LouisMazel/relizy/commit/4700ea2))
- **relizy:** Cover the release preview of unified and grouped monorepos ([abc8f05](https://github.com/LouisMazel/relizy/commit/abc8f05))
- Expect the canary preid when releasing a canary with a profile ([730a6fe](https://github.com/LouisMazel/relizy/commit/730a6fe))
- Cover an onConfirm that throws and bump.yes in the config ([46bb757](https://github.com/LouisMazel/relizy/commit/46bb757))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.3.0-beta.0 (2026-11-12)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.2.1...v2.3.0-beta.0)

### 🚀 Features

- Install relizy with relizy init ([a34383f](https://github.com/LouisMazel/relizy/commit/a34383f))

  `relizy init` now adds relizy to the devDependencies and installs it with the package manager of the project: start with `npx relizy init`, nothing to install before.

  It also asks which AI agents to set up, defaults the registry to the one of your npm config (`.npmrc`), and its next steps list the tokens to set in `.env` to release from your machine.

### 🩹 Fixes

- Detect the repository of an SSH remote in GitLab subgroups ([7c571d6](https://github.com/LouisMazel/relizy/commit/7c571d6))

  An `origin` remote like `git@gitlab.example.com:group/sub/project.git` is now read with its whole path: the compare links of the changelog and the merge request comments work without `repo` in the config.

  relizy warns when the `repository` field of `package.json` or the `origin` remote is found but cannot be read, instead of producing `https://undefined/...` links silently.

- Ask which AI agents to set up in relizy mcp init ([1c2e775](https://github.com/LouisMazel/relizy/commit/1c2e775))

  - In a terminal, `relizy mcp init` asks which AI agents to set up, the detected ones checked
  - `--targets` with an agent other than Claude Code also writes the rules in `AGENTS.md`, read by Codex, Cline and Zed
  - The output tells what changed for which agents, then the next steps

- Show the whole error of a failed release ([f836652](https://github.com/LouisMazel/relizy/commit/f836652))

  - The PR comment and the summary of the CI job give the step where the release stopped and its whole error, without the versions it did not release
  - They still list what already left the machine: the published packages, the pushed commit
  - The error of a hook names it: `before:publish hook failed: ...`

### 📦 Build

- **core:** Upgrade @maz-ui/node to 5.7.0-beta.0 ([c98f13d](https://github.com/LouisMazel/relizy/commit/c98f13d))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.2.1 (2026-11-11)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.2.0...v2.2.1)

### 🩹 Fixes

- Install the commit-msg hook on every clone without husky ([d1907fb](https://github.com/LouisMazel/relizy/commit/d1907fb))

  - Without husky, the hook lives in `.git/hooks`, which is not versioned: `relizy init` now adds `relizy commitlint --install` to the `prepare` script, so every clone gets it at install
  - `relizy commitlint --install` keeps an existing hook with a warning instead of failing, and installs nothing outside a git repository, so it never breaks an install
  - The hook of `.git/hooks` lets the commits through while relizy is not installed, instead of blocking them
  - Once husky is set up, the hook relizy wrote in `.git/hooks` before is removed

- **core:** Fail on a scope that designates an untouched package ([e52f336](https://github.com/LouisMazel/relizy/commit/e52f336))

  The `scope-matches-files` rule is now an error by default instead of a warning: a scope naming a package the commit does not touch gives a misleading changelog entry. Set `commitlint.rules['scope-matches-files']` to `'warn'` to keep the previous behavior, e.g. while a moved package is not released yet.

### 💅 Refactors

- **relizy:** Build on @relizy/core ([0ee8d80](https://github.com/LouisMazel/relizy/commit/0ee8d80))

  relizy now relies on the new `@relizy/core` package for its generic capabilities. Nothing changes for its users: same API, CLI, configuration and behavior, same `v*` tags, GitHub releases and changelog. The MCP server also documents the API of `@relizy/core`.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## v2.2.1-beta.0 (2026-11-10)

[compare changes](https://github.com/LouisMazel/relizy/compare/v2.2.0...v2.2.1-beta.0)

### 🩹 Fixes

- Install the commit-msg hook on every clone without husky ([d1907fb](https://github.com/LouisMazel/relizy/commit/d1907fb))

  - Without husky, the hook lives in `.git/hooks`, which is not versioned: `relizy init` now adds `relizy commitlint --install` to the `prepare` script, so every clone gets it at install
  - `relizy commitlint --install` keeps an existing hook with a warning instead of failing, and installs nothing outside a git repository, so it never breaks an install
  - The hook of `.git/hooks` lets the commits through while relizy is not installed, instead of blocking them
  - Once husky is set up, the hook relizy wrote in `.git/hooks` before is removed

- **core:** Fail on a scope that designates an untouched package ([e52f336](https://github.com/LouisMazel/relizy/commit/e52f336))

  The `scope-matches-files` rule is now an error by default instead of a warning: a scope naming a package the commit does not touch gives a misleading changelog entry. Set `commitlint.rules['scope-matches-files']` to `'warn'` to keep the previous behavior, e.g. while a moved package is not released yet.

### 💅 Refactors

- **relizy:** Build on @relizy/core ([0ee8d80](https://github.com/LouisMazel/relizy/commit/0ee8d80))

  relizy now relies on the new `@relizy/core` package for its generic capabilities. Nothing changes for its users: same API, CLI, configuration and behavior, same `v*` tags, GitHub releases and changelog. The MCP server also documents the API of `@relizy/core`.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))
