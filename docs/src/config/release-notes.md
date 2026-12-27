---
title: Release notes
description: Every option of releaseNotes - the notes, their packages and version, the file, the sections, the details, the references, the dependencies and the forbidden terms.
keywords: releaseNotes config, release notes options, notes, output, frontmatter, types, details, forbidden, providerRelease
category: Configuration
tags: [config, release-notes, changelog]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

- **Type:** `boolean | ReleaseNotesConfig`
- **Default:** `false`

`true` writes one note for the whole project with the defaults below. Rules and examples: [Release Notes](./../guide/release-notes.md).

```ts
import { defineConfig } from 'relizy'

export default defineConfig({
  releaseNotes: {
    notes: [
      { name: 'app', packages: ['desktop', 'engine'], version: 'desktop' },
      { name: 'cli', packages: ['my-cli'] },
    ],
    forbidden: ['codename'],
  },
})
```

To skip the step for a run: `--no-release-notes`, or [`release.releaseNotes: false`](./release.md#steps). The files are formatted as the changelogs, with [`changelog.formatCmd`](./changelog.md#formatcmd).

## notes

- **Type:** `ReleaseNote[]`
- **Default:** one note with every package, named after [`projectName`](./overview.md#projectname) or the root package

| Option            | Type       | Description                                                                                                                                                                  |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`            | `string`   | Identifier of the note, unique: in its path, the logs and `--note`                                                                                                           |
| `packages`        | `string[]` | Names or globs. `'*'` is every package, the scoped ones included. A package can be in several notes                                                                          |
| `version`         | `string`   | Name of the package whose version is the one of the note, one of `packages`. Without a release of this package, no note is written, and its next one tells the changes since |
| `output`, `title` | `string`   | Instead of the ones below, for this note                                                                                                                                     |
| `providerRelease` | `boolean`  | `false` by default. The GitHub or GitLab release of the version takes the text of the note                                                                                   |

A pattern that matches no package, a `version` out of `packages`, or two notes for the same provider release stop the run before anything is written.

## output

- **Type:** `string`
- **Default:** <code v-pre>release-notes/{{version}}.md</code>, or <code v-pre>release-notes/{{name}}/{{version}}.md</code> with several notes

Path of the files, relative to the root. <code v-pre>{{version}}</code> is required: a file already there is kept as a note written by hand.

## title

- **Type:** `string`
- **Default:** <code v-pre>{{version}} - {{date}}</code>

Title of a note, <code v-pre>{{name}}</code> is replaced too. A note without version has its date only.

## frontmatter

- **Type:** `boolean`
- **Default:** `false`

Write `version`, `date` and `name` in a YAML frontmatter instead of the title.

## types

- **Type:** `string[] | Record<string, string>`
- **Default:** `['feat', 'fix', 'perf']`

The commit types kept, in this order. An object also gives the title of their section (`{ feat: 'New' }`), the one of [`types`](./changelog.md#types) otherwise. A breaking change is kept whatever its type, unless this type is off for the whole project (`types: { chore: false }`).

## details

- **Type:** `string[]`
- **Default:** `['feat']`

The types whose entries keep their details: the points written by the AI, or the body of the commit without it ([`changelog.includeCommitBody`](./changelog.md#includecommitbody)). The others have one line. A breaking change always keeps them.

## scopes

- **Type:** `boolean`
- **Default:** `false`

Show the scope before each entry.

## references

- **Type:** `boolean`
- **Default:** `false`

Show the numbers and links of the pull requests and the hashes, and keep the links to the repository.

## dependencies

- **Type:** `boolean`
- **Default:** `false`

List the dependency updates (scope `deps` or `deps-dev`) in a last section, even the ones of a type turned off (`chore: false`). Otherwise they are left out, except the breaking ones.

## prereleases

- **Type:** `boolean`
- **Default:** `true`

Also write a note for each prerelease. A canary never has one.

## forbidden

- **Type:** `(string | RegExp)[]`
- **Default:** `[]`

Terms that must never be in a note. A string is a whole word, whatever its case; a regular expression is used as is. The release stops before anything is published when one is found, see [Forbidden Terms](./../guide/release-notes.md#forbidden-terms).
