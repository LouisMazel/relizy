---
title: Merge Preview
description: Before merging a pull request or a merge request, see what its merge releases - versions, tags, dist-tag, what the pull request brings - and fail the check when the release of the merge would fail.
keywords: merge preview, release preview, pull request preview, merge request preview, next version, what will be released, release check, commit status, squash merge, relizy merge preview
category: Guide
tags: [guide, merge-preview, pull-request, merge-request, github, gitlab, ci]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

## How It Works

[`relizy merge-preview`](./../cli/merge-preview.md) runs in the pipeline of a pull request (GitHub) or a merge request (GitLab), with the options of the job that releases after the merge. It computes the release of the merge, as `relizy release` will run it on the target branch, and writes nothing: no version, no changelog, no commit, no tag, no push, no publish, no hook.

It then:

- comments the pull request with what the merge releases, updated at each push (see [The Comment](#the-comment));
- with [`mergePreview.check`](./../config/merge-preview.md#check), sets the commit status `relizy/merge-preview` on the last commit of the pull request: green with the versions, red when the release of the merge would fail (see [What Fails the Check](#what-fails-the-check)). Off by default: the job itself fails;
- writes the comment in the summary of the CI job, and prints the preview in the terminal: a box per version group with its packages, the problems, the commits not following the commit convention and the warnings;
- exits with an error when the release of the merge would fail.

Relizy does not guess which pipeline releases: the CI says it, by running the preview with the release type and the options of its release job. A preview of the release job `relizy release --minor --config web --yes` is `relizy merge-preview --minor --config web`.

## Set It Up

`relizy init` offers the merge preview (yes by default, and with `--yes`). In a project already set up, `relizy merge-preview init` only adds its workflow.

### GitHub Actions

The [relizy action](./github-actions.md) with `command: merge-preview`, on the pull requests into the branch that releases:

```yaml
name: Merge preview

on:
  pull_request:
    branches: [main]
    # edited: a new title (the commit of a squash merge) or a new base
    types: [opened, synchronize, reopened, edited]

concurrency:
  group: merge-preview-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  merge-preview:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
      issues: write
      statuses: write
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: relizy/action@v2
        with:
          command: merge-preview
          # The release-type and the profile of the release job, and its options that change the release, e.g.:
          # profile: beta
          # args: --config web
```

The default checkout of a pull request is its merge commit with the target branch: the preview is computed on it.

### GitLab CI

The `merge-preview` component of the [CI/CD catalog](./gitlab-ci.md), next to the `release` one. It runs in the merge request pipelines into the default branch:

```yaml
include:
  - component: gitlab.com/relizy/relizy/release@2
  - component: gitlab.com/relizy/relizy/merge-preview@2
    inputs:
      # The release-type and the profile of the release job, and its options that change the release, e.g.:
      profile: beta
      args: --config web
```

Give the merge preview the [profile](./../config/profiles.md) of the release job (`profile` input of the action and of the component, `--profile` of the CLI, relizy 2.3.0 or later): it previews the versions and the dist-tag of that profile, and a canary profile previews a canary version (`canary: true` in the report).

The comment needs `GITLAB_TOKEN` (an access token with the `api` scope): the `CI_JOB_TOKEN` of the job cannot comment. When the merge request is behind its target branch (a pipeline that is not a merged results one), the target branch is merged into the clone of the job before the preview.

### Any CI

Run `relizy merge-preview`, with the options of the release job, in the pipeline of the pull request. Relizy reads the pull request from the variables of GitHub Actions (`GITHUB_BASE_REF`, the event of the run) and GitLab CI (`CI_MERGE_REQUEST_*`). Elsewhere, and on a local run, it previews the next release of the current branch in the terminal, without comment nor commit status:

```bash
relizy merge-preview
```

### Outside the Pipeline

From a terminal or an app, `--pr-number` (`prNumber` of [`mergePreview()`](./../api/merge-preview.md)) previews a pull request without its pipeline. It only prints the preview; `--comment` (`comment: true`) also posts it:

```bash
# Print what the merge of the pull request 42 releases
relizy merge-preview --pr-number 42

# Print it and post it on the pull request
relizy merge-preview --pr-number 42 --comment
```

- Relizy reads the pull request from the API of GitHub or GitLab (target branch, last commit, title) and computes the merge on the current checkout.
- `--comment` replaces the comment relizy already posted, never adds a second one. `--check` sets the commit status. `mergePreview.comment` and `mergePreview.check` of the config only apply in the pipeline.
- The checkout must be the last commit of the pull request. Otherwise, nothing is posted and the preview is the next release of the current branch.
- The token is the one of the config, else the one of the logged-in `gh` or `glab` (see [Tokens](./../config/overview.md#tokens)).

When nothing is posted, the report says why in `mergePreview.posted.reason`: not asked (no `--comment`), or, with a warning of the command, no token, forge unknown (`repo.provider`), pull request not found or closed, checkout not its last commit, refused by the API.

### Pull Requests That Do Not Release

The merge of a pull request into a branch that does not release (`develop`, when `main` releases) changes the next release all the same. Run the merge preview on these pull requests too, with `--next-release`: the comment is titled `The next release` instead of `If you merge this pull request`, and shows the versions of the next release with the pull request. The pull requests into the branch that releases keep the preview of their merge.

```yaml
on:
  pull_request:
    branches: [main, develop]
    types: [opened, synchronize, reopened, edited]

jobs:
  merge-preview:
    # the rest of the job as above
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: relizy/action@v2
        with:
          command: merge-preview
          # The merge of a pull request into develop does not release
          args: ${{ github.base_ref != 'main' && '--next-release' || '' }}
```

The versions are the ones of the release job, computed on the target branch with the pull request: give the options of the job that releases. The job fails as well when the next release would fail.

## How the Merge Is Computed

The preview is the real release of the merge: the commits of the target branch not released yet, plus the ones of the pull request. Each released package tells what the pull request brings to it (`this PR: 1 feature`) and what comes from the target branch (`main: 1 fix`).

A **squash merge** turns the commits of the pull request into one commit, whose message decides the bump: a pull request of `fix:` commits titled `feat!: new API` releases a major. [`mergePreview.squash`](./../config/merge-preview.md#squash) tells whether the merge squashes. By default (`auto`), Relizy asks the provider:

- **GitHub**: the method of the auto-merge when it is enabled, else the merge methods allowed by the repository (only squash, or no squash). The commit follows the settings of the repository: its title is the title of the pull request, or the message of its only commit (`COMMIT_OR_PR_TITLE`, the default), and its body holds the messages of the commits (`COMMIT_MESSAGES`, the default: a `BREAKING CHANGE:` of a commit stays one), the description or nothing;
- **GitLab**: the squash option of the project, else the one of the merge request. The commit is the title of the merge request.

When only the merge will tell (several methods allowed), the preview computes both, and shows both when they release different versions.

## What Fails the Check

The check fails, and the job exits with an error, only when the release of the merge would fail, or release a broken result. A major bump or a merge that releases nothing are normal outcomes: they never fail it.

- **A version already published**: the new version of a package is already on its registry, the publish would fail. The registry is checked with the token of the job; when it cannot tell (a private registry without token), the preview only warns. With [`publish.staged`](./../config/publish.md#staged), a planned version already staged and awaiting approval counts as taken too, and the problem names the fix: `relizy stage approve` or `relizy stage reject`. The staged versions are read with your npm login, so only outside a CI and without trusted publishing (a local preview, an application); in a CI the publish error stays the safety net, and a stage list that cannot be read never fails the preview.
- **A tag already taken**: a tag of the release already exists on the remote, the push would fail.
- **A squash commit that is not a Conventional Commit**: the release would ignore the changes of the pull request. Write its title as `type(scope): subject`.
- **An error**: an invalid config, or a bump that cannot be computed.

A squash title that is not a Conventional Commit fails the check only when the merge squashes for sure: the repository only allows squash merges, or the auto-merge squashes. When the merge method is left open, they are warnings of the comment: a merge commit or a rebase does not have them. A project that never squashes sets [`mergePreview.squash`](./../config/merge-preview.md#squash) to `false`, or turns the squash merges off in the settings of the repository.

To block the merge of a pull request whose release would fail:

- **GitHub**: require the check of the merge preview job in the protection of the branch or in a ruleset (Settings > Branches, or Settings > Rules), or the status `relizy/merge-preview` with [`mergePreview.check`](./../config/merge-preview.md#check);
- **GitLab**: turn on _Pipelines must succeed_ (Settings > Merge requests > Merge checks). The failed job of the merge preview fails the pipeline, so it blocks the merge.

## Commits Not Following the Commit Convention

The commits of the pull request, and its squash commit, are linted with [`relizy commitlint`](./../commitlint/index.md) when [`mergePreview.commitlint`](./../config/merge-preview.md#commitlint) is `true`, or `auto` and the project uses it: a `commitlint` option in its config, or a commit-msg hook running `relizy commitlint` (husky, lefthook, simple-git-hooks, the hooks of git). It is off by default: a [commitlint job](./../commitlint/index.md#lint-the-commits-of-a-pull-request) fails on them, before the merge.

The commits failing it are only warnings, in their own section of the comment and of the terminal: they never fail the check nor the job, and the history is often too late to reword. `relizy release` does not lint the commits: a commit such as `feat: 3.1.0` breaks the convention of the project (its subject is too short), but it is a Conventional Commit, released as a feature. As `relizy commitlint`, the preview follows the merge method:

- the squash commit starts with _If you squash merge_ when the merge method is left open;
- the commits a squash merge drops, when it squashes for sure, are folded apart (_1 commit not kept by the squash merge_);
- the squash commit is not linted with [`commitlint.title: 'off'`](./../commitlint/config.md#title), nor when it takes the message of the only commit of a GitHub pull request (the commit is linted).

`--commitlint` and `--no-commitlint` override it for a run.

## The Comment

The comment has its own hidden marker, `<!-- relizy-merge-preview -->`: it is updated in place at each run (with [`prComment.mode: 'recreate'`](./../config/pr-comment.md#mode), posted again at the bottom of the pull request and the previous one deleted), apart from the comments of the [releases of the pull request](./pr-comment.md) (canary, prerelease). After the merge, the release of the merge rewrites it with what was released: the prediction becomes the result.

```markdown
### 🔮 If you merge this pull request

relizy releases **2 packages** from `main`, published with the dist-tag `latest`:

**maz-ui** `5.2.0` → `5.3.0` (tag `v5.3.0`)

| Package     | Version           | Why                |
| ----------- | ----------------- | ------------------ |
| maz-ui      | `5.2.0` → `5.3.0` | this PR: 1 feature |
| @maz-ui/mcp | `5.2.0` → `5.3.0` | `main`: 1 fix      |

<sub>Computed on `main@abc1234` + this pull request `@def5678` · commits kept: the repository does not allow squash merges · by <a href="https://relizy.dev">relizy</a></sub>
```

The footer tells the commit of the target branch the preview was computed on: the preview runs at each push of the pull request, not when the target branch moves on. The release of the merge always computes the versions again.

## Tokens and Permissions

The comment and the commit status use the token of the provider releases (`tokens.github` or `tokens.gitlab`, see [Tokens](./../config/overview.md#tokens)):

- **GitHub**: the `GITHUB_TOKEN` of the job, with `pull-requests: write` and `issues: write` (the comment) and `statuses: write` (the status, with `mergePreview.check`). The pull requests opened from a fork get a read-only token: the preview is printed in the summary of the job, without comment nor status.
- **GitLab**: a project or personal access token with the `api` scope, in `GITLAB_TOKEN`.
- **Registry**: none for public packages on npmjs.com, checked without token. Restricted packages and private registries need the registry token (`NPM_TOKEN`) to tell whether a version is published; `relizy init` adds it then. Without it, the preview only warns.

`--no-comment` turns the comment off, `--check` turns the status on (or [`mergePreview.comment`](./../config/merge-preview.md#comment) and [`mergePreview.check`](./../config/merge-preview.md#check)).

## Limits

- There is no preview of a canary: it publishes right away, from the commit of the pull request.
- A project whose relizy does not know `merge-preview` fails with an unknown command: update relizy.
