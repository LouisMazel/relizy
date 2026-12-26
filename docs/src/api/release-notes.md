---
title: releaseNotes()
description: Write the release notes from Node.js with releaseNotes(), for a bump result, the current versions or a range of commits, and get their content.
keywords: relizy release notes api, releaseNotes, ReleaseNotesOptions, ReleaseNotesStepData
category: API Reference
tags: [api, release-notes, typescript]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

```ts
function releaseNotes(options?: Partial<ReleaseNotesOptions>): Promise<ReleaseNotesStepData>
```

`releaseNotes()` runs [`relizy release-notes`](./../cli/release-notes.md). It resolves to `{ notes }`, one per file: `name`, `version` (none for a dated note), `file`, `content`, and `kept: true` for a file already there. It throws when [`releaseNotes`](./../config/release-notes.md) is not set in the config.

## Options

The flags of [`relizy release-notes`](./../cli/release-notes.md#options), camelCased, and the [shared options](./usage.md#shared-options):

| Option            | Description                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `bumpResult`      | `BumpResultTruthy`, the result of [`bump()`](./bump.md): the notes of the versions it released       |
| `from`, `to`      | The commit range, for every note                                                                     |
| `notes`           | Only these notes, by name (`--note`)                                                                 |
| `overwrite`       | Replace the files already there                                                                      |
| `formatCmd`       | Overrides [`changelog.formatCmd`](./../config/changelog.md#formatcmd)                                |
| `privatePackages` | Overrides [`monorepo.privatePackages`](./../config/monorepo.md#privatepackages)                      |
| `ai`              | `true` or `false` forces or disables the AI, see [`ai.releaseNotes`](./../config/ai.md#releasenotes) |
| `safetyCheck`     | `false` skips the check of the AI provider                                                           |

See [ReleaseNotesOptions](./../typedoc/interfaces/ReleaseNotesOptions.md) for the types.

## Example

```ts
import { releaseNotes } from 'relizy'

const { notes } = await releaseNotes({ dryRun: true, overwrite: true })

for (const { file, content } of notes) {
  console.log(file, content)
}
```

## See Also

- [`relizy release-notes`](./../cli/release-notes.md)
- [Release Notes](./../guide/release-notes.md)
