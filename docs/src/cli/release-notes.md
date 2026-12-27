---
title: release-notes
description: Write the release notes of a version for the users of the product, or write them again, without bump, commit nor publication.
keywords: relizy release-notes, release notes command, regenerate release notes, overwrite, public changelog
category: CLI Reference
tags: [cli, release-notes, changelog]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

## Usage

```bash
relizy release-notes [options]
```

`release-notes` is a [step of `release`](./release.md#steps), after the changelogs, when [`releaseNotes`](./../config/release-notes.md) is set. Alone, it writes the notes of the current versions: the last release when they are tagged, else the version prepared by [`bump`](./bump.md). It only writes files: commit them yourself. The [global options](./commands.md#global-options) apply too (`--dry-run`, `--ai-preview`, `--group`...).

## Options

| Flag                        | Description                                                                               | Config                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `--from <ref>`              | Start of the commit range, for every note, instead of the previous release                | [`from`](./../config/overview.md#from-to)                             |
| `--to <ref>`                | End of the commit range. The notes have the version and the date of this ref              | [`to`](./../config/overview.md#from-to)                               |
| `--note <name...>`          | Only write these notes                                                                    | [`releaseNotes.notes`](./../config/release-notes.md#notes)            |
| `--overwrite`               | Replace a file already there, kept otherwise                                              | -                                                                     |
| `--format-cmd <cmd>`        | Command run after writing the notes, <code v-pre>{{files}}</code> replaced by their paths | [`changelog.formatCmd`](./../config/changelog.md#formatcmd)           |
| `--no-format-cmd`           | Do not format the notes (no formatter detected)                                           | [`changelog.formatCmd: false`](./../config/changelog.md#formatcmd)    |
| `--private-packages <mode>` | `release`: tell the private packages too, `ignore`: leave them out                        | [`monorepo.privatePackages`](./../config/monorepo.md#privatepackages) |
| `--ai`, `--no-ai`           | Force or disable the AI for the notes                                                     | [`ai.releaseNotes`](./../config/ai.md#releasenotes)                   |

## Examples

```bash
# Preview the notes, with the real text of the AI
relizy release-notes --overwrite --dry-run --ai-preview

# Write the notes of the last release again
relizy release-notes --overwrite

# An older note
relizy release-notes --note app --from desktop@0.2.0 --to desktop@0.3.0 --overwrite
```

## See Also

- [release](./release.md)
- [Release Notes](./../guide/release-notes.md)
- [`releaseNotes()`](./../api/release-notes.md)
