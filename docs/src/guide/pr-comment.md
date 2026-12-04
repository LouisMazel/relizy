---
title: PR Comments
description: Post the summary of each release on the pull request or merge request it comes from, on GitHub and GitLab, with Relizy.
keywords: pr comment, pull request comment, merge request comment, release comment, github pr, gitlab mr, pr-number, relizy pr comment
category: Guide
tags: [guide, pr-comment, github, gitlab, pull-request, merge-request]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

## How It Works

`relizy release` comments the pull request as its last step (see [the steps of a release](./../cli/release.md#steps)), when [`release.prComment`](./../config/release.md#steps) is `true` (the default). `--no-pr-comment` skips it. [`relizy pr-comment`](./../cli/pr-comment.md) posts a comment on its own.

A comment that cannot be posted (no pull request, no token, an API error) is reported with a warning: it never fails the release.

By default, Relizy edits its previous comment on the pull request instead of adding one. To keep it at the bottom of the conversation instead, where the collapsed comments cannot hide it, set [`prComment.mode`](./../config/pr-comment.md#mode) to `recreate`: Relizy posts a new comment and deletes the previous one.

Before the merge, [`relizy merge-preview`](./merge-preview.md) posts its own comment, what the merge releases. The release of the merge, which finds the pull request from its commit, rewrites this comment with what it released; the releases of the open pull request (canary, prerelease) keep their own comment.

## Finding the Pull Request

Relizy comments the first one of:

1. the pull request of `--pr-number`;
2. the pull request of the CI run: the pipeline of a GitLab merge request, or a GitHub Actions run of a `pull_request` event, open or just merged (`types: [closed]` with `if: github.event.pull_request.merged`);
3. for a **prerelease** started by hand (a manual or scheduled run, or a local one): the **open** pull request whose source branch is the current branch, the one that prepares the version;
4. the pull request merged into the current branch by the commit the release started from (before its release commit): the release of a merge, even when an open pull request leaves from this branch (the one syncing `main` into `develop`);
5. the open pull request whose source branch is the current branch;
6. the pull request of the commit the release started from, merged or not.

They are looked for in the repository of the config (`repo`, else the `repository` field of the closest `package.json`, else the `origin` remote). A re-run updates the comment of the release instead of posting another one (see [`prComment.mode`](./../config/pr-comment.md)).

It finds nothing:

- for a commit pushed without pull request;
- outside a run of the pull request, for one opened from a fork, whose commits are not in the repository.

Give the number with `--pr-number` in these cases (Bitbucket is not supported, even with `--pr-number`):

```bash
pnpm exec relizy release --yes --pr-number 42
```

```yaml
# GitHub Actions, in a workflow triggered by pull_request
- uses: relizy/action@v2
  with:
    args: --pr-number ${{ github.event.pull_request.number }}
```

Without pull request, the comment is skipped with the warning `No PR/MR detected. Use --pr-number to specify one manually.` In dry-run, the preview shows `PR: Not detected`. Without a token that can comment, the step tells why instead: `Pull request not commented: no GitLab token...`. The release goes on.

## Tokens

The comment uses the token of the provider releases (`tokens.github` or `tokens.gitlab`): see [Tokens](./../config/overview.md#tokens). On GitLab, the job token (`CI_JOB_TOKEN`) cannot comment the merge requests: set `GITLAB_TOKEN`.

- **GitHub**: the token needs the permission to comment the pull requests. With the `GITHUB_TOKEN` of GitHub Actions, grant `pull-requests: write` to the job (see [GitHub Actions](./github-actions.md)).
- **GitLab**: a project or personal access token with the `api` scope, sent in the `PRIVATE-TOKEN` header (see [GitLab CI](./gitlab-ci.md)); the OAuth token of `glab auth login` is sent in `Authorization: Bearer`.

A self-hosted instance is reached on the domain of `repo` (`https://<domain>/api/v3` for GitHub Enterprise, `https://<domain>/api/v4` for GitLab).

## The Comment of a Release

With `relizy release`, the comment is the **summary of the release**, the same as the end of the terminal output and the summary of the GitHub Actions run (see [`release.report`](./../config/release.md#report)):

- a title: `🚀 Released <name> <version>` (up to 2 versions, else the count of the released packages: `🚀 Released 13 packages of <projectName>`), `🧪 Dry run: <name> <version>`, `ℹ️ Nothing to release` or `❌ Release failed` with the error;
- a short recap: what the release contains (`3 features · 2 fixes · 1 contributor`), each step that ran with its status and the links of what it created (npm pages, provider releases, tweet; counted beyond 2), the skipped steps left out, the AI rewrites, the install command and the [staged versions](./staged-publishing.md) awaiting approval. The versions and the tags are in the tables of the packages;
- the packages and their versions: one table, or one per [version group](./version-groups.md) titled with its `title`, its version and its version mode, the `unified`/`selective` group first;
- a footer: the branch, the date, and the [credit](./../config/overview.md#credit) (Relizy with a link by default, and its logo on github.com and gitlab.com).

```markdown
## 🚀 Released maz-ui `5.2.1`, @maz-ui/eslint-config `5.1.0`

...

### maz-ui `5.2.1` (selective)

| Package       | Version           |
| ------------- | ----------------- |
| `maz-ui`      | `5.2.0` → `5.2.1` |
| `@maz-ui/mcp` | `5.2.0` → `5.2.1` |

### Tooling (independent)

| Package                 | Version           |
| ----------------------- | ----------------- |
| `@maz-ui/eslint-config` | `5.0.0` → `5.1.0` |
```

When nothing is released, the comment says so (`No commit since the last release triggers a new version.`). When the release fails, it shows the error and the steps done before it.

The private packages are listed only with [`monorepo.privatePackages: 'release'`](./../config/monorepo.md#privatepackages), and never get an install command: see [Private Projects](./private-projects.md).

## The Comment of `relizy pr-comment`

Without a release, `relizy pr-comment` comments the current state of the project, read from the `package.json` files:

- the title `🚀 Release published`;
- the version of the root `package.json` (not with the `independent` mode), the dist-tag when it is not `latest`, the date and the branch;
- the packages and their versions;
- the install commands of the published packages (with `release.publish` not `false`), and of their dist-tag.

## Dry Run

```bash
relizy release --dry-run
relizy pr-comment --dry-run
```

The dry run looks for the pull request (it calls the API of the provider to find it), then shows the comment with the pull request found, the mode and the status. It posts nothing.

## See Also

- [`relizy pr-comment`](./../cli/pr-comment.md)
- [`prComment()`](./../api/pr-comment.md)
- [PR Comment Configuration](./../config/pr-comment.md)
- [CI/CD](./ci-cd.md)
