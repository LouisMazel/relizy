---
title: AI Configuration
description: Options of the AI rewrites of the changelogs, of the provider release notes and of the social posts - provider, model, credentials, language, fallback, prompts and targets.
keywords: ai config, ai provider, claude-code, ai-sdk, model, anthropic api key, extraGuidelines, systemPromptOverrides, providerRelease ai, social ai
category: Configuration
tags: [config, ai, claude, ai-sdk, release-notes, social]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

Every AI rewrite is off by default: turn on the targets you want with [`changelog`](#changelog), [`releaseNotes`](#releasenotes), [`providerRelease`](#providerrelease) and [`social`](#social). Setup of the providers, dry run and examples: [AI-Enhanced Changelogs](./../guide/ai-changelog.md).

```ts
import { defineConfig } from 'relizy'

export default defineConfig({
  ai: {
    language: 'en',
    changelog: { enabled: true },
    providerRelease: { enabled: true },
    social: {
      twitter: { enabled: true },
      slack: { enabled: true },
    },
  },
})
```

## provider

- **Type:** `'claude-code' | 'ai-sdk'`
- **Default:** `'claude-code'`

- `claude-code`: Claude, through `@yoloship/claude-sdk` and the `claude` CLI.
- `ai-sdk`: any model of the [Vercel AI SDK](https://ai-sdk.dev/) (OpenAI, Google, Mistral, Anthropic...), through `ai` and the package of the provider.

## providers

Options of each provider, by name.

### claude-code {#providers-claude-code}

#### apiKey

- **Type:** `string`
- **Default:** `tokens.ai['claude-code'].apiKey`, read from `RELIZY_ANTHROPIC_API_KEY` or `ANTHROPIC_API_KEY`

Anthropic API key.

#### oauthToken

- **Type:** `string`
- **Default:** `tokens.ai['claude-code'].oauthToken`, read from `RELIZY_CLAUDE_CODE_OAUTH_TOKEN` or `CLAUDE_CODE_OAUTH_TOKEN`

Claude Code OAuth token.

The API key and the OAuth token are resolved each on its own (this option, else `tokens.ai`, else the environment), and both are given to the Claude SDK. The safety check fails when neither is set. See [Tokens](./overview.md#tokens).

#### model {#claude-code-model}

- **Type:** `string`
- **Default:** `'haiku'`

Alias (`haiku`, `sonnet`, `opus`) or versioned id of the Claude model.

### ai-sdk {#providers-ai-sdk}

#### model {#ai-sdk-model}

- **Type:** `LanguageModel`
- **Required** with `provider: 'ai-sdk'`

A model of a provider package, or a model id of the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) (`'openai/gpt-5-mini'`, with `AI_GATEWAY_API_KEY`). Relizy does not read the credentials of this provider: the provider package reads its own environment variable (`OPENAI_API_KEY` for `@ai-sdk/openai`), or the options of an instance you create:

```ts
import { createOpenAI } from '@ai-sdk/openai'
import { defineConfig } from 'relizy'

const openai = createOpenAI({ apiKey: process.env.MY_OPENAI_API_KEY })

export default defineConfig({
  ai: {
    provider: 'ai-sdk',
    providers: {
      'ai-sdk': { model: openai('gpt-5-mini') },
    },
  },
})
```

#### reasoning

- **Type:** the `reasoning` option of `generateText()` of `ai` (`'provider-default'`, `'none'`, `'low'`, `'medium'`, `'high'`...)
- **Default:** not sent, the default of the provider applies

Reasoning effort, for the models that support it. A lower effort makes the rewrite faster and cheaper.

## language

- **Type:** `string`
- **Default:** `'en'`

Language of the output, as an ISO 639-1 code (`fr`) or an English name (`French`). Only the prose is translated: the code, the identifiers, the package names and the section headings stay as they are. To translate the headings, set the `title` of the [`types`](./changelog.md#types).

## fallback

- **Type:** `'raw' | 'fail'`
- **Default:** `'raw'`

When a call fails (network, quota, credentials):

- `raw`: warn, and keep the text without AI. With several versions in a post, a version missing from the output also keeps its raw changelog.
- `fail`: throw. `relizy changelog`, `relizy provider-release` and `relizy social` fail with code `1`; in `relizy release`, the step is marked as failed and the release goes on, as for any failed provider release or post. A failed changelog stops the release, before anything is published.

## onlyStable

- **Type:** `boolean`
- **Default:** `true`

Rewrite only the stable versions: a prerelease (`2.0.0-beta.0`, a canary) keeps its raw changelog, without an AI call. In a post announcing several versions, only its stable versions are rewritten. A prerelease bump (`--prerelease`, `--prepatch`, `--preminor`, `--premajor`) does not check the AI provider either (credentials, `claude` CLI): its AI never runs. The `onlyStable` of a target overrides it, e.g. to rewrite the notes of the prereleases but not their posts:

```ts
export default defineConfig({
  ai: {
    onlyStable: true,
    providerRelease: { enabled: true, onlyStable: false },
  },
})
```

## extraGuidelines

- **Type:** `string | { global?: string, changelog?: string, releaseNotes?: string, providerRelease?: string, twitter?: string, slack?: string, teams?: string }`

Directives appended to the built-in prompts. In the changelogs and the release notes, each change is rewritten on its own: they apply to the text of a change (the tone, the length, what to mention), not to the sections. They can also leave changes out (`'Write nothing for a change invisible to users'`): a change the model writes nothing for is not listed, except a breaking change, and a `CHANGELOG.md` entry left without any change gets [`templates.emptyChangelogContent`](./commit-templates.md#emptychangelogcontent). Without `extraGuidelines`, a change written empty keeps its raw text. A string applies to every target. With an object, `global` applies to every target, then `changelog`, `releaseNotes`, `providerRelease`, `twitter`, `slack` or `teams` to its target:

```ts
export default defineConfig({
  ai: {
    extraGuidelines: {
      global: 'Never mention the internal codename "Phoenix".',
      slack: 'Mention the team owning each change when the scope tells it.',
      twitter: 'Add the #opensource hashtag.',
    },
  },
})
```

## systemPromptOverrides

- **Type:** `{ changelog?: string, releaseNotes?: string, providerRelease?: string, twitter?: string, slack?: string, teams?: string }`

Replaces the whole built-in prompt of a target: the base prompt, the prompt of the platform and the `extraGuidelines` are not sent for it. Prefer `extraGuidelines` to add rules.

Placeholders:

- <code v-pre>{{language}}</code>: [`language`](#language);
- <code v-pre>{{maxLength}}</code>: the length budget of the post. On Twitter, what the template leaves within `social.twitter.postMaxLength`. On Slack, `social.slack.postMaxLength`, else 2500 in `summary` format; in `full` format without `postMaxLength`, there is no budget and the placeholder is left as is.

With `releaseNotes`, your prompt replaces the writing guidelines only: the changes are still written one by one, and the output format and the forbidden terms are always appended.

With a prompt of yours for another target, the changelog is rewritten as a whole: the model receives it in a `<changelog>` tag, after a `<release-context>` tag (project, version, previous version and kind of release, when known) and, with [`includeDiff`](#includediff) or [`includePrDescription`](#includeprdescription), a `<changes>` tag whose instructions are always appended. When a post announces several versions, each changelog is sent in a `<release id="..." title="...">` element, and the instructions to answer one `<release id="...">` element per version are always appended, overridden prompt or not.

```ts
export default defineConfig({
  ai: {
    systemPromptOverrides: {
      twitter: 'Write one tweet of at most {{maxLength}} characters, in {{language}}, without hashtag.',
    },
  },
})
```

## includeDiff

- **Type:** `boolean | { exclude?: string[], maxSize?: number }`
- **Default:** `false`

Send the code of the changes to the AI, for every target: the diff of each commit, or of each pull request with [`changelog.groupByPr`](./changelog.md#groupbypr). The AI then understands a short message (`fix: login`). See [Give More Context](./../guide/ai-changelog.md#give-more-context).

::: warning
Your source code is sent to the AI provider, and each call costs more. The files that may hold secrets are left out and the known formats of tokens are masked: it lowers the odds of sending a secret, it does not remove them.
:::

- `exclude`: globs of the files left out, relative to the root, added to the default ones: lockfiles, `CHANGELOG.md`, snapshots, `dist/`, minified and generated files, SVG, `.env*`, `.npmrc`, keys and certificates. The binary files are never sent.
- `maxSize`: the largest size sent by call, in bytes, `100000` by default (about 25,000 tokens). The changes share it, 20,000 each at most: over it, the AI gets the smallest files, the list of the others and the messages of the commits. `claude-code` accepts about 120,000, changelog included.

```ts
export default defineConfig({
  ai: {
    changelog: { enabled: true },
    includeDiff: {
      exclude: ['src/generated/**'],
    },
  },
})
```

## includePrDescription

- **Type:** `boolean`
- **Default:** `false`

Send the description of the pull requests to the AI, for every target, with [`changelog.groupByPr`](./changelog.md#groupbypr) (a description does not match a single commit: without it, a warning and no description). It only tells why: the commits and the diff win when they contradict it. With [`includeDiff`](#includediff), the AI can spot an outdated description; without it, it only has the commits.

Read from the GitHub or GitLab API with a [token](./overview.md#tokens). An empty description or an unfilled template is ignored, its comments and checkboxes are removed. Without a token, or when the API fails, the rewrite goes on without it.

## changelog

### enabled {#changelog-enabled}

- **Type:** `boolean`
- **Default:** `false`

Rewrite the changes of the `CHANGELOG.md` files. In a release, the GitHub and GitLab releases with the same changes get the same text, without a second call (unless their prompts differ: `extraGuidelines` or `systemPromptOverrides` of one of them).

One call per changelog, the root one and one per released package, without the changes already written by another one: a package alone to change often needs none. The root changelog of an `independent` release gathers the ones of its packages, without a call. `relizy provider-release` alone, after the release, takes the text of the version in the `CHANGELOG.md` instead of calling the AI (unless the entry is missing or raw, or a `generate:changelog` hook changes the file). The [`generate:changelog`](./hooks.md#generate-changelog) hook runs on the rewritten text.

`--ai` of `relizy release` does not turn it on: set it here.

### onlyStable {#changelog-onlystable}

- **Type:** `boolean`
- **Default:** [`ai.onlyStable`](#onlystable)

Leave the changelogs of the prereleases without AI. A [version group](./monorepo.md#groups) can have its own `ai.changelog`, which replaces the one of the project: repeat `enabled` in it. Only `root` and `packages` keep the value of the project.

### root {#changelog-root}

- **Type:** `boolean`
- **Default:** `true`

Rewrite the root `CHANGELOG.md` of a monorepo. A changelog left out keeps its raw text, without an AI call:

```ts
export default defineConfig({
  ai: {
    changelog: {
      enabled: true,
      root: true, // the root CHANGELOG.md
      packages: false, // not the ones of the packages
    },
  },
})
```

| `ai.changelog`                    | Version mode             | AI calls                 |
| --------------------------------- | ------------------------ | ------------------------ |
| `root: true, packages: false`     | `unified` or `selective` | One, for the root        |
| `root: false, packages: ['my-a']` | Any                      | One, for `my-a`          |
| `root: true, packages: false`     | `independent`            | One per released package |
| `root: false, packages: false`    | Any                      | None                     |

In `independent` mode, the root changelog gathers the ones of the packages: with `root: true`, each of its sections is rewritten, even the one of a package left out, whose own file stays raw. Set `root: false` to save these calls.

### packages {#changelog-packages}

- **Type:** `boolean | string[]`
- **Default:** `true`

Rewrite the `CHANGELOG.md` of every package (`true`), of none (`false`), or of the ones in the list, by name or glob: `['maz-ui', '@maz-ui/*']`. `'*'` is every package, the scoped ones included.

`root` and `packages` have no effect on a single package: `enabled` is enough.

## releaseNotes

- **Type:** `{ enabled?: boolean, onlyStable?: boolean }`
- **Default:** `{ enabled: false }`

Let the AI write the entries of the [release notes](./release-notes.md), in plain words for the users of the product: one call per note, whatever [`changelog`](#changelog) says. The model leaves out what the users cannot notice, never a breaking change, and an entry with a [forbidden term](./release-notes.md#forbidden) is written a second time. A file already written is never sent.

It is an option of the whole project: a note can gather several version groups. When the AI fails, [`fallback: 'raw'`](#fallback) leaves the titles of the pull requests in the note: use `'fail'` when they must not get out. `--ai` of `relizy release` does not turn it on.

## providerRelease

### enabled {#providerrelease-enabled}

- **Type:** `boolean`
- **Default:** `false`

Rewrite the body of the GitHub and GitLab releases: the changes only, the compare link and the contributors are kept as generated. One call per provider release (one per package of an `independent` release).

### onlyStable {#providerrelease-onlystable}

- **Type:** `boolean`
- **Default:** [`ai.onlyStable`](#onlystable)

Leave the notes of the prereleases without AI. Overrides [`ai.onlyStable`](#onlystable) for the provider releases.

A [version group](./monorepo.md#groups) can override `enabled` and `onlyStable` with its own `ai.providerRelease`, e.g. to create the releases of an `independent` group without AI:

```ts
export default defineConfig({
  ai: { providerRelease: { enabled: true } },
  monorepo: {
    groups: [
      { name: 'main', versionMode: 'selective', packages: ['packages/*'] },
      { name: 'tooling', versionMode: 'independent', packages: ['tooling/*'], ai: { providerRelease: { enabled: false } } },
    ],
  },
})
```

## social

### twitter {#social-twitter}

- **Type:** `{ enabled?: boolean, onlyStable?: boolean }`
- **Default:** `{ enabled: false }`

Rewrite the changelog of the tweet as short highlights, the most exciting first: Relizy keeps the ones that fit, at least one per version. Only when `social.twitter.enabled` is also `true`.

### slack {#social-slack}

- **Type:** `{ enabled?: boolean, onlyStable?: boolean }`
- **Default:** `{ enabled: false }`

Rewrite the changelog of the Slack message. The model writes standard markdown (never Slack mrkdwn), that Relizy converts with the [`changelog`](./social.md#slack-changelog) of the message: 3 to 8 bullets in `summary` format, every change in `full` format. Only when `social.slack.enabled` is also `true`.

### teams {#social-teams}

- **Type:** `{ enabled?: boolean, onlyStable?: boolean }`
- **Default:** `{ enabled: false }`

Rewrite the changelog of the Teams cards as 3 to 8 short bullets (bold, italic and links only, as a card renders them). Only when `social.teams.enabled` is also `true` and [`social.teams.changelog`](./social.md#teams-changelog) is `'summary'`.

One call per enabled platform and per release, even when the post announces several versions. The `onlyStable` of a platform overrides [`ai.onlyStable`](#onlystable) for its posts.

## CLI

`--ai` and `--no-ai` of `relizy release`, `relizy provider-release` and `relizy social` turn the release notes and the posts on or off for the run. `--no-ai` turns the changelogs off too, `--ai` only turns them on with `relizy changelog`. It is the same for [`releaseNotes`](#releasenotes), with `relizy release-notes`. A dry run never calls the AI, unless `--ai-preview`: see [Dry Run](./../guide/ai-changelog.md#dry-run).
