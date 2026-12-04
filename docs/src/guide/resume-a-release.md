---
title: Resume a Release
description: Resume a release that failed - what a failure leaves at each step, the one safety rule of --skip-existing-versions, and the re-run in GitHub Actions and GitLab CI.
metaDescription: 'Resume a failed release safely: what each failure leaves behind, re-run the same commit with --skip-existing-versions, in GitHub Actions and GitLab CI.'
keywords: resume release, failed release, re-run release, skip-existing-versions, version already published, push refused, release recovery, re-run failed jobs, gitlab retry
category: Guide
tags: [guide, ci-cd, recovery, publish]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

## The Rule

**Re-run the release from the same commit, with `--skip-existing-versions`.** The versions already published are skipped, the next steps run: commit, tags, push.

Never after new commits: the release would compute the same version again, skip its publication (it exists), and tag the new commits with a version that does not contain them. Relizy guards the usual cases: a release stops when its branch moved since it started, and without the flag a version already published fails the release. It cannot prove that a published version comes from a commit, so it adds no "resume" flag.

After a failure that published versions, the error is followed by how to resume. In CI:

```text
2 versions are already published. To resume, re-run the release from commit a1b2c3d (the same commit, never after new commits) with --skip-existing-versions.
```

On a laptop, it tells to push the local commit and its tags, or to restore the files first, as below.

## What a Failure Leaves

| The release failed at                                                     | What is left                                                                | Resume                                                                                                                                                             |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `publish`, after some packages                                            | Files restored, no commit nor tag, the published versions on the registry   | Re-run the same commit with `--skip-existing-versions`                                                                                                             |
| `commit-and-tag` or `push`, in CI                                         | Everything published, the clone and its commit lost                         | The same re-run: same versions from the same last tag, publish skipped, then commit, tags and push. The branch is protected: [see below](#the-branch-is-protected) |
| `commit-and-tag`, on a laptop                                             | Everything published, the files of the bump and the changelogs left changed | Restore the files (below), then the same re-run                                                                                                                    |
| `push`, on a laptop                                                       | The release commit and its tags, local only                                 | `git push && git push --follow-tags` (a re-run finds nothing to release). The branch is protected: [see below](#the-branch-is-protected)                           |
| `push`: the branch received commits that conflict with the release        | The tags on the remote, pushed alone, outside the history of the branch     | A re-run stops and prints `git fetch --tags && git merge <tag> && git push`                                                                                        |
| `approve`                                                                 | The release is pushed and tagged, versions still staged                     | `relizy stage approve --all`                                                                                                                                       |
| A step after the push: `provider-release`, `sync`, `social`, `pr-comment` | The release is published and tagged                                         | The command of the step alone: `relizy provider-release`, `relizy sync`, `relizy social`, `relizy pr-comment`                                                      |
| The process was killed                                                    | Files written by the bump and the changelog                                 | Restore the files (below), then one of the rows above                                                                                                              |

A git hook (`pre-commit`, `commit-msg`) that refuses the release commit once packages are published does not fail the release: the commit is made again without the hooks, with a warning. Set [`release.noVerify`](./../config/release.md) to never run them.

**Restore the files**: `git restore --staged --worktree .`, then delete the changelogs the release created (`git status` lists them). Check first that you have no change of your own: this drops every uncommitted change of the tracked files.

The step that stopped the release is `failedStep` of the [report](./../config/release.md#report) (`Publish`, `Commit`, `Push`...): a script or an app reads it to pick the row.

Before re-running, check what is published and tagged: `relizy release --dry-run`, or [`previewRelease({ checks: true })`](./../api/preview-release.md) and the `preview_release` tool of the [MCP server](./ai-agents.md). Staged versions stay staged: never approved by a re-run, see them with [`relizy stage list`](./../cli/stage.md).

## The Branch Is Protected

The branch, its tags: all or nothing. When the branch refuses the release commit (a required pull request, a ruleset), no tag is pushed. A remote without atomic push (Azure Repos) gets the branch first, then the tags.

**In CI**: give the job a token allowed to bypass the rule, see [Protected Branches](./ci-cd.md#protected-branches), then re-run the same commit with `--skip-existing-versions`. Merge nothing before: a release stops when its branch moved.

**On a laptop**, when you cannot push to the branch, merge the release commit with a pull request:

```bash
git push origin HEAD:refs/heads/release-1.2.0
# Merge the pull request with a merge commit, then:
git pull --ff-only
git push --follow-tags
```

Only a **merge commit**: a squash or a rebase makes another commit, and the tags would be outside the history of the branch. When the branch requires a linear history, ask someone allowed to bypass the rule to push the release commit as is.

## In GitHub Actions

"Re-run failed jobs" runs the same commit again and raises `github.run_attempt`: skip the existing versions on a re-run only. Not with a checkout of a branch (`ref:` of `actions/checkout`): its re-run takes the latest commit.

```yaml
- uses: relizy/action@v2
  with:
    args: ${{ github.run_attempt > 1 && '--skip-existing-versions' || '' }}
```

## In GitLab CI

"Retry" runs the job again on the same commit, with the same arguments. To resume, include the component a second time, for a pipeline run with a variable (Build > Pipelines > Run pipeline, `RESUME_RELEASE` = `true`).

A new pipeline takes the **latest commit** of the branch: only run it when nothing landed on the branch since the failed release.

```yaml
include:
  - component: gitlab.com/relizy/relizy/release@2
    rules:
      - if: $RESUME_RELEASE != "true"
  - component: gitlab.com/relizy/relizy/release@2
    inputs:
      args: --skip-existing-versions
    rules:
      - if: $RESUME_RELEASE == "true"
```

A canary is not resumed: run it again, with `--skip-existing-versions` (see [Canary Releases](./prereleases.md#canary-releases)).
