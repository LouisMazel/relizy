# Changelog

## @relizy/core@2.6.0-beta.15 (2026-12-26)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.14...@relizy/core@2.6.0-beta.15)

### 🚀 Features

- **core:** List the commits of long-lived branches and keep the order of the version groups in the changelogs ([#279](https://github.com/LouisMazel/relizy/pull/279))

  `isLongLivedBranch()` tells whether a branch stays after its merge (`develop`, `main`, `release/*`...), and `getMergedPullRequests()` gives the `branch` and the `owner` of each pull request when its merge commit names them.

- **core:** Write release notes for the users of a product, and choose the changelogs the AI rewrites ([#281](https://github.com/LouisMazel/relizy/pull/281))

  `formatChangelogEntry()` writes the line of a change on its own, with or without its scope, its references and its body, for a document that has its own sections:

  ```ts
  import type { GitCommit } from '@relizy/core'
  import { formatChangelogEntry } from '@relizy/core'

  export function toLines(commits: GitCommit[]): string[] {
    return commits.map(commit => formatChangelogEntry({ commit, scope: false, references: false }))
  }
  ```

  `readChangedCode()` also takes a list of directories in `path`, and `redactSecrets()` keeps the regular expressions instead of emptying them.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.14 (2026-12-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.13...@relizy/core@2.6.0-beta.14)

### 🚀 Features

- **core:** Tell the release jobs that cannot get the OIDC ID token of npm ([d44b599](https://github.com/LouisMazel/relizy/commit/d44b599))

  `readReleaseWorkflows` now gives `jobsWithoutIdToken`: the releasing jobs that cannot publish with trusted publishing, without the `id-token: write` permission on GitHub or the `NPM_ID_TOKEN` id token on GitLab.

### 🩹 Fixes

- **core:** Stop asking for a 2FA code when npm is not logged in ([9aa267e](https://github.com/LouisMazel/relizy/commit/9aa267e))

  npm now prints a notice about the tokens that bypass 2FA with every error, and relizy took any failed npm command for a request for a one-time password: `relizy trust`, the publish and the staged approvals asked for a code instead of saying what failed.

  The notice is ignored, the errors of relizy (`TrustedPublisherError`...) are never a request for a code, and a 401 of `npm trust` now says to log in with `npm login`.

### 📦 Build

- **deps:** Update 4 maz-ui packages ([#269](https://github.com/LouisMazel/relizy/pull/269))

  - @maz-ui/icons 5.9.0-beta.4 -> 5.9.0-beta.7
  - @maz-ui/node 5.8.0-beta.1 -> 5.8.0-beta.2
  - @maz-ui/themes 5.9.0-beta.4 -> 5.9.0-beta.7
  - @maz-ui/utils 5.9.0-beta.4 -> 5.9.0-beta.7
  - maz-ui 5.9.0-beta.4 -> 5.9.0-beta.7

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.13 (2026-12-04)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.12...@relizy/core@2.6.0-beta.13)

### 🚀 Features

- **core:** Commitlint counts the catalog entries, merge-preview --next-release ([#258](https://github.com/LouisMazel/relizy/pull/258))

  With the new `catalogs` option, a commit changing an entry of a catalog (`pnpm-workspace.yaml`, `.yarnrc.yml`, bun's root `package.json`) also touches the packages using this entry, as in the release: `commit.packages` lists them, and `commit.catalogPackages` the ones reached only through the catalog.

  The catalogs are compared at `hash` (with its parent), in the staged files without it, or from the merge base of `from` with `to` for a squash commit. `single-package` then tells to commit the catalog change apart.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.12 (2026-12-03)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.11...@relizy/core@2.6.0-beta.12)

### 🚀 Features

- **core:** Post the comment of a pull request from CI with upsertPullRequestComment() ([50ae5ea](https://github.com/LouisMazel/relizy/commit/50ae5ea))

  `detectRunPullRequest()` reads the pull request of the CI job, `upsertPullRequestComment()` updates or creates its comment found by a marker, `getEnvForgeToken()` reads the token as the CLI does.

### 📦 Build

- **deps:** Update the maz-ui packages to 5.9.0-beta.4 ([95a1e7b](https://github.com/LouisMazel/relizy/commit/95a1e7b))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.11 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.10...@relizy/core@2.6.0-beta.11)

### 🩹 Fixes

- **core:** The first stable version of a package that only had prereleases now starts at the package's (or repository's) creation, instead of the last prerelease, so changelog, release notes and posts hold every commit ([e3d2ba4](https://github.com/LouisMazel/relizy/commit/e3d2ba4))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.10 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.9...@relizy/core@2.6.0-beta.10)

### 🩹 Fixes

- **core:** `--skip-existing-versions` now skips a version JFrog refuses with `Cannot modify pre-existing version` (HTTP 403) when its versions cannot be read first, instead of stopping the release ([#252](https://github.com/LouisMazel/relizy/pull/252))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.9 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.8...@relizy/core@2.6.0-beta.9)

### 🩹 Fixes

- **core:** Packages of an `independent` group that moved to another directory while releases continued in the former one now get the right changes and bumps ([#250](https://github.com/LouisMazel/relizy/pull/250))

  - Commits start at the release of the package's version (such as `v6.21.0`), not at an old tag of its own or the start of the repository
  - The same start applies to the stable version after its first prereleases, and to `provider-release` and `social` run alone
  - Published peer dependency ranges are read from the package's former directory, so a breaking change of a peer dependency gives it a major

- **core:** A `git pull` running at the same time as a release no longer fails with `Cannot rebase onto multiple branches`: fetches leave `.git/FETCH_HEAD` untouched ([#251](https://github.com/LouisMazel/relizy/pull/251))

  - Fetches use `--no-write-fetch-head` on git 2.29 or later; older git versions keep the plain `git fetch`
  - `getGitFetchArgs` is now exported from `@relizy/core` to build such fetch arguments

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.8 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.7...@relizy/core@2.6.0-beta.8)

### 🩹 Fixes

- **core:** Commitlint scopes shared by several packages and directories without `package.json` ([#247](https://github.com/LouisMazel/relizy/pull/247))

  - `scope-matches-files` accepts a commit touching any package that shares the scope's folder name (e.g. `packages/components` and `docs/components`); the error names them all, released ones first
  - `scope-required` suggests the scope of the touched package, found by its exact name
  - Directories matched by the package patterns without a `package.json` are skipped with a debug message only; a missing root `package.json` is still reported

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.7 (2026-12-01)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.6...@relizy/core@2.6.0-beta.7)

### 🚀 Features

- **core:** `pushGitChanges` accepts a new `mergeTrailers` option: trailers such as `Co-authored-by: ...` added to the merge commit made when the remote branch moved during a release ([#246](https://github.com/LouisMazel/relizy/pull/246))

  - Without `mergeTrailers`, the merge commit keeps git's usual message and nothing changes
  - With it, the merge commit keeps git's usual message ("Merge remote-tracking branch ...") and ends with the trailers; the released commit and its tags stay unchanged

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.6 (2026-11-30)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.5...@relizy/core@2.6.0-beta.6)

### 🩹 Fixes

- **core:** `getStagedApprovalUrl` now returns the "Staged Packages" page of npm, `https://www.npmjs.com/settings/~/staged-packages`, instead of a link npm redirected to a package named `settings` ([4170d18](https://github.com/LouisMazel/relizy/commit/4170d18))

  - npm replaces `~` with the logged in account, so the link works for whoever approves
  - A staged version that needs web 2FA now fails with reason `web-auth` and this "Staged Packages" URL

### 📖 Documentation

- **core:** The documentation of the trusted publisher creation now says that an expired configuration must be revoked before it is created again ([1220e65](https://github.com/LouisMazel/relizy/commit/1220e65))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.5 (2026-11-30)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.4...@relizy/core@2.6.0-beta.5)

### 🩹 Fixes

- **core:** Release push is now all or nothing, and the CI workflow detection used by `relizy trust` and `relizy init` is more precise ([#245](https://github.com/LouisMazel/relizy/pull/245))

  - `pushGitChanges` with `followTags` runs `git push --atomic --follow-tags`: a branch refused by protection no longer leaves the tags alone on the remote
  - Remotes without atomic push (Azure Repos) get the branch first, then the tags once it is accepted, with a warning
  - When the moved remote branch cannot be merged into the release commit, a `RejectedPushMergeError` (new export) is thrown; the tags are still pushed alone
  - `readReleaseWorkflows` finds the `relizy/action` and the GitLab component, keeping only publishing jobs (not merge previews, other commands or `--dry-run`) with their environment
  - `readReleaseWorkflows` follows the local files included by `.gitlab-ci.yml`, `extends`, anchors and `!reference`; the new `readCiFileJobs` export does the same for one CI file's content

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.4 (2026-11-30)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.3...@relizy/core@2.6.0-beta.4)

### 🔥 Performance

- **core:** Releases and previews are faster on monorepos with catalogs or moved packages: the same `package.json` at a given commit is now read from git only once per run ([d2abd08](https://github.com/LouisMazel/relizy/commit/d2abd08))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.3 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.2...@relizy/core@2.6.0-beta.3)

### 🩹 Fixes

- **core:** Create the right release with provider-release alone, with the text of the changelog ([#243](https://github.com/LouisMazel/relizy/pull/243))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.2 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.1...@relizy/core@2.6.0-beta.2)

### 🚀 Features

- **core:** Changelogs can now group commits by merged pull request, with one line per pull request, using the new `getMergedPullRequests()` and `groupCommitsByPullRequest()` ([#241](https://github.com/LouisMazel/relizy/pull/241))

  - `getMergedPullRequests()` reads pull requests merged with a merge commit on GitHub, GitLab and Bitbucket, from git
  - `groupCommitsByPullRequest()` gives one line per pull request from its title, as a squash merge would. A non-conventional title takes the strongest type of its commits
  - Breaking changes keep their own line. Merging a long-lived branch such as `develop` is not a group, but the pull requests inside it are
  - The `main` or `develop` branch of a fork now counts as a pull request branch, through the `owner` option
  - GitLab reference links such as `!12` now point to the right URL

- **core:** New `readChangedCode()` reads the code changed by commits or a pull request, and `redactSecretsInText()` masks secrets in any text ([#242](https://github.com/LouisMazel/relizy/pull/242))

  - `readChangedCode()` returns the diff of commits, or the final diff of a pull request, within `maxSize`. It skips lockfiles, built files, env files, keys and certificates, and masks known secret formats
  - Files over the size limit are listed as omitted, and the smallest files are kept first. The `exclude` option leaves out more paths
  - `redactSecretsInText()` masks tokens, private keys and URL passwords in a text
  - `transformBody` of `renderChangelog()` now also receives the commits of the body
  - A pull request title scoped to another package, such as `feat(relizy): ...`, no longer shows that scope in this package's changelog. It takes the scope of the package's commits

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.1 (2026-11-29)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.6.0-beta.0...@relizy/core@2.6.0-beta.1)

### 🚀 Features

- **core:** Write and read the commit status of a release with `formatReleaseStatus()`, `parseReleaseStatus()` and `readReleaseStatus()` ([46fc1e0](https://github.com/LouisMazel/relizy/commit/46fc1e0))

  The commit status `relizy/release` (`RELEASE_STATUS_CONTEXT`) tells where a CI release stands, as its log cannot be read by a program while it runs: `running <step>: <label>`, `released <version>`, `released <n> packages`, `canary <version>`, `nothing to release`, `failed <step>: <error>`, `cancelled <step>`, at most 140 characters, the secrets given masked.

  - `formatReleaseStatus()` gives the state and the description to post on GitHub or GitLab.
  - `parseReleaseStatus()` reads them back; a text it does not know, or one that does not match its state, is `unknown`: never an error.
  - `readReleaseStatus()` reads the last `relizy/release` status of a commit from GitHub or GitLab, for an app following a release.

  New exports only, nothing else changes.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.6.0-beta.0 (2026-11-28)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.5.0...@relizy/core@2.6.0-beta.0)

### 🚀 Features

- **core:** Stage, approve and publish on npm with staging, trusted publishing and the web 2FA ([14b916f](https://github.com/LouisMazel/relizy/commit/14b916f))

  The building blocks of npm staged publishing and trusted publishing: stage a version (`publishToRegistryWithResult({ staged })`, `packAndUpload()`), list, approve or reject it with one 2FA, set up the trusted publishers of a package, and read how a publish authenticates (`getPublishAuth()`). An account with a security key or a passkey validates on the web page of npm (`onWebAuth`).

  ```ts
  import { approveStagedVersions, listStagedVersions } from '@relizy/core'

  const registry = 'https://registry.npmjs.org/'
  const staged = await listStagedVersions({ cwd: '/repo', registry })

  await approveStagedVersions({
    cwd: '/repo',
    registry,
    versions: staged,
    getOtp: () => undefined,
    onWebAuth: ({ url }) => openInTheBrowser(url),
  })
  ```

- **core:** Read the token of the GitLab CLI with `getGlabCliToken()` ([5a4a486](https://github.com/LouisMazel/relizy/commit/5a4a486))

  `getGlabCliToken(hostname)` returns the token `glab auth login` stored for a GitLab host (`glab config get token --host <hostname>`, 5 second timeout), and undefined when `glab` is missing or not logged in. It is the GitLab counterpart of `getGhCliToken()`.

### 🩹 Fixes

- **core:** Detect bun from its text lockfile `bun.lock` ([4e8404e](https://github.com/LouisMazel/relizy/commit/4e8404e))

  `findPackageManager()` and `detectPackageManager()` now recognise `bun.lock`, the text lockfile of bun 1.2 and later, as bun. It is checked after `bun.lockb`, with the same priority as before over the other lockfiles: a bun project without `packageManager` field is no longer detected as npm.

- **core:** Authenticate the OAuth tokens of GitLab with `Authorization: Bearer` ([5831b8e](https://github.com/LouisMazel/relizy/commit/5831b8e))

  `getGitlabAuthHeader()` sends an OAuth access token of GitLab (64 hexadecimal characters, the token of `glab auth login` in the browser) in `Authorization: Bearer`, the only header GitLab accepts it in: in `PRIVATE-TOKEN`, it was rejected with a 401. The access tokens (personal, project, group) keep `PRIVATE-TOKEN` and the job token `JOB-TOKEN`.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.5.0 (2026-11-20)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.4.0...@relizy/core@2.5.0)

### 🚀 Features

- **core:** Add the single-package commitlint rule and the released packages of a commit ([331b79c](https://github.com/LouisMazel/relizy/commit/331b79c))
- **core:** Require a scope by default on the commits releasing a package ([cb20993](https://github.com/LouisMazel/relizy/commit/cb20993))

  `scope-required` is `['error', 'when-bumping']` by default, and `when-bumping` no longer requires a scope outside a monorepo.

### 🩹 Fixes

- **core:** Read the ranges a package was published with at its last release ([77bdaeb](https://github.com/LouisMazel/relizy/commit/77bdaeb))

  `getOutOfRangeDependencies()` and `getOutOfRangePeers()` take a `ref` option, the last release of the package: its ranges are read from its `package.json` at this ref, a dependency added since then rejects nothing and a package never released has nothing out of range. `findStalePeerDependents()` takes the `refs` of the dependents.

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

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.5.0-beta.1 (2026-11-19)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.5.0-beta.0...@relizy/core@2.5.0-beta.1)

### 🩹 Fixes

- **core:** Read the ranges a package was published with at its last release ([77bdaeb](https://github.com/LouisMazel/relizy/commit/77bdaeb))

  `getOutOfRangeDependencies()` and `getOutOfRangePeers()` take a `ref` option, the last release of the package: its ranges are read from its `package.json` at this ref, a dependency added since then rejects nothing and a package never released has nothing out of range. `findStalePeerDependents()` takes the `refs` of the dependents.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.5.0-beta.0 (2026-11-19)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.4.0...@relizy/core@2.5.0-beta.0)

### 🚀 Features

- **core:** Add the single-package commitlint rule and the released packages of a commit ([331b79c](https://github.com/LouisMazel/relizy/commit/331b79c))
- **core:** Require a scope by default on the commits releasing a package ([cb20993](https://github.com/LouisMazel/relizy/commit/cb20993))

  `scope-required` is `['error', 'when-bumping']` by default, and `when-bumping` no longer requires a scope outside a monorepo.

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

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.4.0 (2026-11-18)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.3.0...@relizy/core@2.4.0)

### 🚀 Features

- **core:** Read the full hash of each commit ([daeff68](https://github.com/LouisMazel/relizy/commit/daeff68))

  `getGitDiff` gives the full hash of each commit as `hash`, next to `shortHash`: a commit built by hand (the simulated squash commit) has none.

- **core:** Add getGitPushTarget and getPosixRelativePath ([2fbefcc](https://github.com/LouisMazel/relizy/commit/2fbefcc))

  `getGitPushTarget(cwd)` tells where `git push` pushes the current branch (its upstream, else `origin`), and `getPosixRelativePath(from, to)` gives a relative path with `/` separators on every platform.

- **core:** Merge a branch into another without checkout ([4215880](https://github.com/LouisMazel/relizy/commit/4215880))

  `syncGitBranch` merges a branch into another one on the remote and pushes it: a fast-forward, or a merge commit computed in memory by `git merge-tree` (git 2.38 or later), without checkout. On a conflict, nothing is pushed and the result gives the files and the commands to merge by hand.

  `remoteBranchExists`, `findGithubPullRequest`, `createGithubPullRequest`, `findGitlabMergeRequest` and `createGitlabMergeRequest` open the pull requests of a sync, and `ensurePushAccess` takes a `branch` to check the push to another branch.

- **core:** Keep the chore(deps) commits and the commits outside every package ([6755da6](https://github.com/LouisMazel/relizy/commit/6755da6))

  `isAllowedCommit` and `getPackageCommits` take `includeDeps` to keep the `chore(deps)` commits, left out by default.

  `getPackageCommits` takes `monorepo.workspacePaths`, the paths of every package of the workspace: the root of a monorepo then also gets the commits changing files outside all of them (CI, scripts, the lockfile).

### 🩹 Fixes

- Detect the repository of an SSH remote in GitLab subgroups ([7c571d6](https://github.com/LouisMazel/relizy/commit/7c571d6))

  An `origin` remote like `git@gitlab.example.com:group/sub/project.git` is now read with its whole path: the compare links of the changelog and the merge request comments work without `repo` in the config.

  relizy warns when the `repository` field of `package.json` or the `origin` remote is found but cannot be read, instead of producing `https://undefined/...` links silently.

- Load a config importing relizy from a project that does not install it ([52bbfb9](https://github.com/LouisMazel/relizy/commit/52bbfb9))

  A config importing relizy (`import { defineConfig } from "relizy"`) gets the running relizy, so it loads when relizy is installed elsewhere and run by an application. The packages also export a default condition, for the loaders resolving with require.

- **core:** Never leave the registry token in the .npmrc of the project ([cdfef5f](https://github.com/LouisMazel/relizy/commit/cdfef5f))

  withRegistryNpmrc wrote the token in the .npmrc of the project, then wrote back what it read before. Two calls at the same time (the registry checks of several packages in a merge preview, or two relizy processes in the same project) took the file of each other for the original, and the last one wrote the token back, for good.

  The calls on the same .npmrc now run one after the other, and the injected lines sit between markers that are never taken for the original content: a block left by another process or a crash is removed instead.

- **core:** Never leave the registry token in the .npmrc of the project ([88cc61b](https://github.com/LouisMazel/relizy/commit/88cc61b))

  withRegistryNpmrc wrote the token in the .npmrc of the project, then wrote back what it read before. Two calls at the same time (the registry checks of several packages in a merge preview, or two relizy processes in the same project) took the file of each other for the original, and the last one wrote the token back, for good.

  The calls on the same .npmrc now run one after the other, and the injected lines sit between markers that are never taken for the original content: a block left by another process or a crash is removed instead.

- **core:** Push with the GitLab token when the runner rewrites the remote URL ([2c3d9da](https://github.com/LouisMazel/relizy/commit/2c3d9da))

  On a GitLab runner putting the job token in the remote URL with an `insteadOf` rule, `ensurePushAccess` now really pushes with the GitLab token: the push no longer fails with the job token while `tokens.gitlab` can push.

  When the GitLab token is set and cannot push either, the error says so and tells what to check on the token, instead of asking for a `GITLAB_TOKEN`. The debug logs show the push URL and the result of the attempt with the token, without the token.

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

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.4.0-beta.3 (2026-11-18)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.4.0-beta.2...@relizy/core@2.4.0-beta.3)

### 🚀 Features

- **core:** Keep the chore(deps) commits and the commits outside every package ([6755da6](https://github.com/LouisMazel/relizy/commit/6755da6))

  `isAllowedCommit` and `getPackageCommits` take `includeDeps` to keep the `chore(deps)` commits, left out by default.

  `getPackageCommits` takes `monorepo.workspacePaths`, the paths of every package of the workspace: the root of a monorepo then also gets the commits changing files outside all of them (CI, scripts, the lockfile).

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.4.0-beta.2 (2026-11-17)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.4.0-beta.1...@relizy/core@2.4.0-beta.2)

### 🚀 Features

- **core:** Merge a branch into another without checkout ([4215880](https://github.com/LouisMazel/relizy/commit/4215880))

  `syncGitBranch` merges a branch into another one on the remote and pushes it: a fast-forward, or a merge commit computed in memory by `git merge-tree` (git 2.38 or later), without checkout. On a conflict, nothing is pushed and the result gives the files and the commands to merge by hand.

  `remoteBranchExists`, `findGithubPullRequest`, `createGithubPullRequest`, `findGitlabMergeRequest` and `createGitlabMergeRequest` open the pull requests of a sync, and `ensurePushAccess` takes a `branch` to check the push to another branch.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.4.0-beta.1 (2026-11-17)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.4.0-beta.0...@relizy/core@2.4.0-beta.1)

### 🩹 Fixes

- **core:** Push with the GitLab token when the runner rewrites the remote URL ([2c3d9da](https://github.com/LouisMazel/relizy/commit/2c3d9da))

  On a GitLab runner putting the job token in the remote URL with an `insteadOf` rule, `ensurePushAccess` now really pushes with the GitLab token: the push no longer fails with the job token while `tokens.gitlab` can push.

  When the GitLab token is set and cannot push either, the error says so and tells what to check on the token, instead of asking for a `GITLAB_TOKEN`. The debug logs show the push URL and the result of the attempt with the token, without the token.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.4.0-beta.0 (2026-11-14)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.3.1-beta.0...@relizy/core@2.4.0-beta.0)

### 🚀 Features

- **core:** Read the full hash of each commit ([daeff68](https://github.com/LouisMazel/relizy/commit/daeff68))

  `getGitDiff` gives the full hash of each commit as `hash`, next to `shortHash`: a commit built by hand (the simulated squash commit) has none.

- **core:** Add getGitPushTarget and getPosixRelativePath ([2fbefcc](https://github.com/LouisMazel/relizy/commit/2fbefcc))

  `getGitPushTarget(cwd)` tells where `git push` pushes the current branch (its upstream, else `origin`), and `getPosixRelativePath(from, to)` gives a relative path with `/` separators on every platform.

### 🩹 Fixes

- Load a config importing relizy from a project that does not install it ([52bbfb9](https://github.com/LouisMazel/relizy/commit/52bbfb9))

  A config importing relizy (`import { defineConfig } from "relizy"`) gets the running relizy, so it loads when relizy is installed elsewhere and run by an application. The packages also export a default condition, for the loaders resolving with require.

- **core:** Never leave the registry token in the .npmrc of the project ([cdfef5f](https://github.com/LouisMazel/relizy/commit/cdfef5f))

  withRegistryNpmrc wrote the token in the .npmrc of the project, then wrote back what it read before. Two calls at the same time (the registry checks of several packages in a merge preview, or two relizy processes in the same project) took the file of each other for the original, and the last one wrote the token back, for good.

  The calls on the same .npmrc now run one after the other, and the injected lines sit between markers that are never taken for the original content: a block left by another process or a crash is removed instead.

- **core:** Never leave the registry token in the .npmrc of the project ([88cc61b](https://github.com/LouisMazel/relizy/commit/88cc61b))

  withRegistryNpmrc wrote the token in the .npmrc of the project, then wrote back what it read before. Two calls at the same time (the registry checks of several packages in a merge preview, or two relizy processes in the same project) took the file of each other for the original, and the last one wrote the token back, for good.

  The calls on the same .npmrc now run one after the other, and the injected lines sit between markers that are never taken for the original content: a block left by another process or a crash is removed instead.

### 📦 Build

- **deps:** Update 6 of my packages ([a2506c5](https://github.com/LouisMazel/relizy/commit/a2506c5))

  - @maz-ui/eslint-config ^5.4.0 -> ^5.5.0
  - @maz-ui/icons ^5.5.0 -> ^5.6.0
  - @maz-ui/themes ^5.5.0 -> ^5.6.0
  - @maz-ui/translations ^5.5.0 -> ^5.6.0
  - @maz-ui/utils ^5.5.0 -> ^5.6.0
  - maz-ui ^5.5.0 -> ^5.6.0

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.3.1-beta.0 (2026-11-12)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.3.0...@relizy/core@2.3.1-beta.0)

### 🩹 Fixes

- Detect the repository of an SSH remote in GitLab subgroups ([7c571d6](https://github.com/LouisMazel/relizy/commit/7c571d6))

  An `origin` remote like `git@gitlab.example.com:group/sub/project.git` is now read with its whole path: the compare links of the changelog and the merge request comments work without `repo` in the config.

  relizy warns when the `repository` field of `package.json` or the `origin` remote is found but cannot be read, instead of producing `https://undefined/...` links silently.

### 📦 Build

- **core:** Upgrade @maz-ui/node to 5.7.0-beta.0 ([c98f13d](https://github.com/LouisMazel/relizy/commit/c98f13d))

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))

## @relizy/core@2.3.0 (2026-11-11)

[compare changes](https://github.com/LouisMazel/relizy/compare/@relizy/core@2.3.0-beta.0...@relizy/core@2.3.0)

No relevant changes since last release

## @relizy/core@2.3.0-beta.0 (2026-11-10)

[compare changes](https://github.com/LouisMazel/relizy/compare/51c1ef18bda9171550303c11b1bae9d7c9a40571...@relizy/core@2.3.0-beta.0)

### 🚀 Features

- **core:** Add the @relizy/core package ([27b57c9](https://github.com/LouisMazel/relizy/commit/27b57c9))

  `@relizy/core` is the toolkit of relizy for versioned JavaScript repositories, usable on its own: git (commits, tags, refs, push), conventional commits and commit linting, workspace packages and catalogs, package managers, versions and bump types, tags and ranges, changelog generation, npm registries and publishing, GitHub and GitLab releases, CI environments.

  Its functions take plain inputs (a working directory, options) and an optional logger, without any relizy configuration. Its API follows semver, and the MCP server of relizy documents every export.

### 🩹 Fixes

- **core:** Fail on a scope that designates an untouched package ([e52f336](https://github.com/LouisMazel/relizy/commit/e52f336))

  The `scope-matches-files` rule is now an error by default instead of a warning: a scope naming a package the commit does not touch gives a misleading changelog entry. Set `commitlint.rules['scope-matches-files']` to `'warn'` to keep the previous behavior, e.g. while a moved package is not released yet.

### ❤️ Contributors

- LouisMazel ([@LouisMazel](https://github.com/LouisMazel))
