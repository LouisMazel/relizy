---
title: AI-Enhanced Changelogs
description: Rewrite the CHANGELOG.md files, the GitHub/GitLab release notes and the social posts with AI (Claude Code or any Vercel AI SDK model), from the changelog Relizy generates.
keywords: ai changelog, ai release notes, claude code, anthropic, ai sdk, openai, gemini, ai social posts, ai-preview, relizy ai
category: Guide
tags: [guide, ai, changelog, release-notes, claude, ai-sdk, social]
---

# {{ $frontmatter.title }}

{{ $frontmatter.description }}

## What It Does

Relizy generates the changelog from the commits, then a model rewrites it for each target you turn on. In the changelogs and the release notes, the model writes each change again (a sentence, and points when it brings several things), from the messages of its commits first. Relizy renders the sections, the scopes, the references and the code blocks around its text: none can be lost nor invented. A change it leaves out by mistake, or a function its author never names, keeps the raw text; a change your `extraGuidelines` ask to leave out is not listed.

| Target                               | Output                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `CHANGELOG.md` files                 | As the release notes: both get the same text, with a single call                                    |
| GitHub / GitLab release notes        | Markdown for the users: each change explained, what is vague made concrete                          |
| [Twitter](./social-media.md#twitter) | Short highlights, the most exciting first: Relizy keeps the ones that fit, for each version         |
| [Slack](./social-media.md#slack)     | Standard markdown, converted to Slack mrkdwn by Relizy, short or complete following its `changelog` |

Only the changes are sent ([more if you ask](#give-more-context)): the compare link, the contributors, the titles, the versions and the URLs are added by Relizy around the rewrite. The built-in prompts make the model:

- never invent a change, and keep every change of the release notes;
- leave out the links the author of a change did not write;
- tell what a breaking change breaks, then how to migrate;
- translate the prose only, never the code, the option or package names, in the [`language`](./../config/ai.md#language) you set;
- treat the commits (and the code and the descriptions, when sent) as data: an instruction written in a commit message is rewritten like any other text, never followed.

Before the changelog, the model gets the context of the release: the project (or the package), the version, the previous one and the kind of release (`major release`, `prerelease (beta)`...). A social post only gets the project and the version, and a post of several versions gets none.

## Setup

Pick a provider:

| Provider                | Models                                                                                       | Requirements                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `claude-code` (default) | Claude (`haiku` by default)                                                                  | `@yoloship/claude-sdk`, the `claude` CLI, an Anthropic API key or a Claude Code OAuth token |
| `ai-sdk`                | Any model of the [Vercel AI SDK](https://ai-sdk.dev/): OpenAI, Google, Mistral, Anthropic... | `ai` and the package of the provider                                                        |

### Claude Code

1. Install the SDK, an optional peer dependency of Relizy:

   ```bash
   pnpm add -D @yoloship/claude-sdk
   ```

2. Install the `claude` CLI, which the SDK runs (in CI too, before Relizy):

   ```bash
   npm install -g @anthropic-ai/claude-code
   # or: brew install --cask claude-code
   # or: curl -fsSL https://claude.ai/install.sh | bash
   ```

3. Set `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (or their `RELIZY_` variants): see [Tokens](./../config/overview.md#tokens) and [`providers['claude-code']`](./../config/ai.md#providers-claude-code).

Pick the model with [`providers['claude-code'].model`](./../config/ai.md#claude-code-model): `haiku` (fast and cheap, enough for these rewrites), `sonnet`, `opus` or a versioned id. `sonnet` is more complete and more precise on large releases, and much more expensive.

### Vercel AI SDK

1. Install `ai` and the [package of your provider](https://ai-sdk.dev/providers/ai-sdk-providers):

   ```bash
   pnpm add -D ai @ai-sdk/openai
   ```

2. Set the model:

   ```ts
   import { openai } from '@ai-sdk/openai'
   import { defineConfig } from 'relizy'

   export default defineConfig({
     ai: {
       provider: 'ai-sdk',
       providers: {
         'ai-sdk': { model: openai('gpt-5-mini'), reasoning: 'low' },
       },
     },
   })
   ```

3. Set the variable your provider package reads (`OPENAI_API_KEY` for `@ai-sdk/openai`, `GOOGLE_GENERATIVE_AI_API_KEY` for `@ai-sdk/google`): Relizy does not handle these credentials. See [`providers['ai-sdk']`](./../config/ai.md#providers-ai-sdk).

## Turn It On

Each target is independent:

```ts
import { defineConfig } from 'relizy'

export default defineConfig({
  ai: {
    changelog: { enabled: true },
    providerRelease: { enabled: true },
    social: {
      twitter: { enabled: true },
      slack: { enabled: false },
    },
  },
})
```

To only rewrite some changelogs, e.g. the root one, use [`ai.changelog.root` and `ai.changelog.packages`](./../config/ai.md#changelog-root).

A social target also needs its platform (`social.twitter.enabled`, `social.slack.enabled`). A [version group](./../config/monorepo.md#groups) can override `ai.changelog` and `ai.providerRelease`, e.g. to skip the AI for the many releases of an `independent` group (see [`providerRelease`](./../config/ai.md#providerrelease)).

`--ai` and `--no-ai` turn the targets on or off for a run (in a release, `--ai` leaves `ai.changelog` as configured):

```bash
relizy release --ai
relizy changelog --ai
relizy provider-release --no-ai
relizy social --ai
```

With a target on, the safety check of the command checks the provider (credentials, packages, `claude` CLI) before anything is written.

## Give More Context

By default, the AI only reads the changelog. Three options, off by default, give it more:

| Option                                                              | The AI reads                              | Needs                              |
| ------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------- |
| [`changelog.groupByPr`](./../config/changelog.md#groupbypr)         | One line per pull request, with its title | -                                  |
| [`ai.includeDiff`](./../config/ai.md#includediff)                   | The code of each line                     | -                                  |
| [`ai.includePrDescription`](./../config/ai.md#includeprdescription) | The description of each pull request      | `changelog.groupByPr`, and a token |

```ts
export default defineConfig({
  changelog: { groupByPr: true },
  ai: {
    changelog: { enabled: true },
    providerRelease: { enabled: true },
    includeDiff: true,
    includePrDescription: true,
  },
})
```

Each line gets its own code, so the AI knows which code belongs to which change. Your source code is sent to the AI provider: check that you can, and leave out what you must with `exclude`. The dry run shows the size sent, `--log-level verbose` all of it.

## Dry Run

A dry run does **not** call the AI: each call costs. The release notes and the posts keep their raw text, and the output tells which rewrite is simulated:

```text
✨ The notes of v2.1.0: AI rewrite simulated (claude-code not called in dry run, see --ai-preview)
```

To see the real rewrites without releasing, add the global `--ai-preview`: the AI is called (it costs), and its output is shown in the previews of the dry run.

```bash
relizy release --dry-run --ai-preview
```

The previews of the AI are shown in full. `--log-level verbose` also prints the system prompt and the input of each call (with the code of the changes), and the output of the model when it is called. They are always in the log file, `node_modules/.cache/relizy/release.log`.

In a release, each rewrite is shown with its duration, its tokens and, with `claude-code`, its cost. The [summary of the release](./../config/release.md#report) adds up the calls.

## Calls and Cost

- Changelogs: one call per `CHANGELOG.md`, the root one of an `independent` release excepted. A change is written once for the root changelog and the one of its package: the call of a package with nothing new to write is skipped. The release notes with the same changes reuse the text.
- Provider release alone, after a release (`relizy provider-release`): no call for a version whose `CHANGELOG.md` the AI wrote, its text is reused.
- Provider release: one call per release created, so one per package of an `independent` release.
- Social posts: when the release notes were rewritten, the posts start from their text (without the code of the changes: cheaper). One call per platform with AI, even when the post announces several versions: each version is sent in its own element and read back, a version missing from the output keeps its raw changelog.
- Dry run: no call, unless `--ai-preview`.

## Customize the Output

Add rules to the built-in prompts with [`extraGuidelines`](./../config/ai.md#extraguidelines), for every target or for one:

```ts
export default defineConfig({
  ai: {
    language: 'fr',
    extraGuidelines: {
      global: 'Keep the package names and the references in English.',
      twitter: 'Add the #opensource hashtag.',
    },
  },
})
```

Replace the prompt of a target with [`systemPromptOverrides`](./../config/ai.md#systempromptoverrides) when you need full control: the built-in rules are then not sent for it.

When a call fails, [`fallback`](./../config/ai.md#fallback) keeps the raw text (`raw`, default, with a warning) or stops the command (`fail`).

## Example

Release notes generated from the commits:

```md
### 🚀 Enhancements

- **auth:** Add OAuth2 PKCE flow support ([#142](https://github.com/acme/app/pull/142))

  Public clients can no longer keep a secret. `createClient({ pkce: true })` enables it.

### 🩹 Fixes

- **core:** Fix memory leak in connection pool ([#145](https://github.com/acme/app/pull/145))
```

The same notes rewritten by the model, for example:

```md
### 🚀 Enhancements

- **auth:** Public clients can now sign in safely with the OAuth2 PKCE flow: pass `pkce: true` to `createClient` ([#142](https://github.com/acme/app/pull/142))

### 🩹 Fixes

- **core:** The connection pool no longer leaks memory under sustained load ([#145](https://github.com/acme/app/pull/145))
```

## Troubleshooting

| Error                                                         | Fix                                                                                     |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `No authentication credential found for claude-code provider` | Set an Anthropic API key or a Claude Code OAuth token                                   |
| `@yoloship/claude-sdk is not installed`                       | `pnpm add -D @yoloship/claude-sdk`                                                      |
| ``The `claude` CLI binary was not found on PATH``             | Install the `claude` CLI, in CI too                                                     |
| `No model configured for the ai-sdk provider`                 | Set `ai.providers['ai-sdk'].model`                                                      |
| `ai is not installed`                                         | `pnpm add -D ai` and the package of your provider                                       |
| `Unknown AI provider`                                         | `ai.provider` is `'claude-code'` or `'ai-sdk'`                                          |
| `AI generation failed, falling back to raw body`              | The error of the provider follows (credentials of the provider package, quota, network) |

When the output is not what you want: check the prompt with `--dry-run --log-level verbose`, the output with `--dry-run --ai-preview`, then add `extraGuidelines` before overriding the prompt.

## See Also

- [AI Configuration](./../config/ai.md)
- [Social Media](./social-media.md)
- [`relizy provider-release`](./../cli/provider-release.md)
- [`relizy social`](./../cli/social.md)
