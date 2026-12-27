---
title: Release Notes
description: Write a clean text for the people who use your product, next to the changelogs - one entry per pull request, without scopes, hashes nor internal details, with or without AI.
keywords: release notes, public changelog, product updates, what's new, user-facing changelog, AI release notes, forbidden words, monorepo release notes
category: Guide
tags: [guide, release-notes, changelog, ai, monorepo]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

A changelog tells everything, package by package, to the people who develop. A release note tells the people who use the product what is new, once.

|         | Changelog                                      | Release note                                      |
| ------- | ---------------------------------------------- | ------------------------------------------------- |
| For     | The developers                                 | The users                                         |
| Scope   | One per package, and the root                  | One per product, whatever its packages            |
| Content | Every listed type, scopes, links, contributors | Features, fixes and performance, nothing internal |
| File    | `CHANGELOG.md`, one entry added per version    | One file per version                              |

## Turn It On

```ts
// relizy.config.ts
import { defineConfig } from 'relizy'

export default defineConfig({
  releaseNotes: true,
})
```

`relizy release` then writes `release-notes/1.2.0.md` after the changelogs and commits it with the release:

```md
# 1.2.0 - 2026-12-26

## 🚀 Enhancements

- Sign in from the app

## 🩹 Fixes

- Keep the session after a restart
```

Preview it with `relizy release --dry-run`. The rules:

- **One entry per pull request**, even when it changes several packages, or per commit without pull request. When the note does not tell the type of a pull request (`docs: ...`), the features and the fixes it holds are told one by one. It works without [`changelog.groupByPr`](./../config/changelog.md#groupbypr).
- **A breaking change is always kept**, with its migration steps, in its own section.
- **A change made then reverted** before the release is left out, with its revert.
- **Only the changes of the packages** are told: a commit that changes none of them (the CI, the scripts of the root) stays in the root changelog.
- **The dependency updates are left out** (scope `deps`), unless [`dependencies`](./../config/release-notes.md#dependencies) is on.
- **Nothing internal**: no scope, no number, no hash, no link to the repository. The links to other sites and the code blocks stay, and so does a number in the middle of a sentence (`the crash of #13`).
- A prerelease has its note, and the stable version after it tells everything since the last stable one. A canary has none.

Without AI, a note is worth what the titles of your pull requests are worth: Relizy cannot guess that a sentence is internal.

## One Note per Product

In a monorepo, declare a note per product. Its packages can come from several [version groups](./version-groups.md):

```ts
export default defineConfig({
  releaseNotes: {
    notes: [
      { name: 'app', packages: ['desktop', 'engine', 'shared'], version: 'desktop' },
      { name: 'cli', packages: ['my-cli'] },
    ],
  },
})
```

This writes `release-notes/app/0.3.0.md` and `release-notes/cli/2.1.0.md`.

The version of a note is:

1. the one of its `version` package. **Without a release of this package, there is no note**: the changes of the other packages wait for its next release, and are told then;
2. without `version`, the one of its only package, or the one its packages always share (`unified`, `selective`);
3. else none: the note has the date only (`release-notes/2026-12-26.md`, then `2026-12-26-2.md` the same day).

Private packages need [`monorepo.privatePackages: 'release'`](./../config/monorepo.md#privatepackages).

## Write Them With AI

[`ai.releaseNotes`](./../config/ai.md#releasenotes) lets the AI write each entry in plain words for the users. It is off by default, and does not depend on the AI of the changelogs:

```ts
export default defineConfig({
  releaseNotes: true,
  ai: {
    fallback: 'fail', // no raw title in a public text when the AI fails
    releaseNotes: { enabled: true },
    changelog: { enabled: false },
  },
})
```

One call per note. The model only writes the texts: it cannot move nor invent an entry. It leaves out what the users cannot notice, never a breaking change. When several commits without pull request tell the same news, it writes one entry for them: never for a pull request nor a breaking change. A fix is only told by a feature when it repairs this very feature. `--log-level verbose` lists the changes left out or told together. `relizy release --dry-run --ai-preview` shows the real text. Providers and credentials: [AI-Enhanced Changelogs](./ai-changelog.md).

### Change the Prompt

Add your rules to the built-in prompt with [`ai.extraGuidelines.releaseNotes`](./../config/ai.md#extraguidelines): the tone, the words of your product, what to leave out.

```ts
export default defineConfig({
  releaseNotes: true,
  ai: {
    language: 'fr',
    releaseNotes: { enabled: true },
    extraGuidelines: {
      releaseNotes: 'Speak to the user directly. Say "workspace", never "repository".',
    },
  },
})
```

To write it all yourself, replace it with [`ai.systemPromptOverrides.releaseNotes`](./../config/ai.md#systempromptoverrides). Relizy still adds the output format and the forbidden terms after your text.

## Forbidden Terms

List what must never get out. A string is a whole word, whatever its case; a regular expression is used as is:

```ts
export default defineConfig({
  releaseNotes: {
    forbidden: ['codename', /\bJIRA-\d+\b/],
  },
})
```

The final file is checked, even written by hand. When a term is found, the release stops **before anything is published or committed**, and its files are put back. With AI, the model knows the terms and gets a second try first.

To fix it, correct the line of a file written by hand. Else write the file by hand, or run the release again when the term comes from the AI. Renaming a pull request already merged changes nothing: its title is read in the merge commit.

## Write a Note by Hand

Create the file of the version before the release (`release-notes/1.2.0.md`) and commit it: Relizy keeps it as it is, without AI nor formatting.

To write again a note already there:

```bash
relizy release-notes --overwrite
```

An older one, with the version and the date it had, also when the last release left the product out:

```bash
relizy release-notes --note app --from desktop@0.2.0 --to desktop@0.3.0 --overwrite
```

See [`relizy release-notes`](./../cli/release-notes.md).

## On GitHub and GitLab

With `providerRelease`, the GitHub or GitLab release of the version takes the text of the note, without its title, instead of the changelog:

```ts
export default defineConfig({
  releaseNotes: {
    scopes: true,
    references: true,
    notes: [
      { name: 'ecosystem', packages: ['maz-ui', '@maz-ui/*'], providerRelease: true },
    ],
  },
})
```

It replaces the release of the root version for a `unified` or `selective` package, and the one of the package that gives its version to the note for an `independent` one. The other releases keep their changelog.

## On a Website

`frontmatter` writes the version, the date and the name as data instead of the title, and `output` puts the files where your site reads them:

```ts
export default defineConfig({
  releaseNotes: {
    output: 'apps/site/content/changelog/{{version}}.md',
    frontmatter: true,
    types: { feat: 'New', fix: 'Fixed', perf: 'Faster' },
  },
})
```

## In CI

`relizy release` writes the notes: nothing to add to your workflow. The command alone does not commit. To get its files from a job:

```yaml
- uses: relizy/action@v2
  with:
    command: release-notes
    args: --overwrite
- uses: actions/upload-artifact@v4
  with:
    name: release-notes
    path: release-notes
```

## See Also

- [Release notes config](./../config/release-notes.md)
- [`relizy release-notes`](./../cli/release-notes.md)
- [Changelog](./changelog.md)
