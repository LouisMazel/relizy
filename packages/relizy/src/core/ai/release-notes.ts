import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import type { AIEntryText } from './entries'
import type { AIReleaseContext } from './prompts'
import { Buffer } from 'node:buffer'
import { logger } from '@maz-ui/node'
import { getErrorMessage } from '@maz-ui/utils/helpers/getErrorMessage'
import { plural } from '@relizy/core'
import { isAIPreviewEnabled, reportDetail, reportProgress } from '../progress'
import { findForbiddenTerms } from '../release-notes/forbidden'
import { getReleaseNotes } from '../release-notes/options'
import { isPrereleaseOnlyRelease } from '../version'
import { isPullRequestCommit } from './changes'
import { buildEntriesPrompt, parseEntries, parseSameEntries } from './entries'
import { assemblePrompt, isAIRunInRelease, reportAIInput, rewrite, simulateRewrite } from './index'
import { RELEASE_NOTES_FORMAT_PROMPT } from './prompts'
import { getAIProvider } from './registry'

/**
 * The entries of the release notes written by the AI: the model writes the
 * text of each change, relizy keeps the structure
 */

/** True when the AI writes a release note of the run, whose versions are known or not */
export function usesAIReleaseNotes({ config, versions }: { config: ResolvedRelizyConfig, versions?: string[] }): boolean {
  if (getReleaseNotes(config)?.prereleases === false && isPrereleaseOnlyRelease(config, versions)) {
    return false
  }

  return Boolean(config.ai?.releaseNotes?.enabled) && isAIRunInRelease(config, 'releaseNotes', versions)
}

function getSystemPrompt(config: ResolvedRelizyConfig, forbidden: (string | RegExp)[]): string {
  const terms = forbidden.map(term => `\`${String(term)}\``).join(', ')

  return [
    assemblePrompt(config, 'releaseNotes'),
    ...(terms
      ? [`Never write these terms, nor what matches these regular expressions: ${terms}. Say it another way.`]
      : []),
    RELEASE_NOTES_FORMAT_PROMPT.replaceAll('{{language}}', config.ai.language ?? 'en'),
  ].join('\n\n')
}

function getForbiddenTexts({ summary, points }: AIEntryText, forbidden: (string | RegExp)[]): string[] {
  return findForbiddenTerms([summary, ...points].join('\n'), forbidden).map(({ text }) => text)
}

interface AIReleaseNoteOptions {
  config: ResolvedRelizyConfig
  /** The changes, each one once whatever the packages it changes */
  lines: GitCommit[]
  /** The directories of the packages of the note */
  paths: string[]
  context: AIReleaseContext
  noteName: string
  forbidden: (string | RegExp)[]
  /** The changes with a summary only */
  isSummaryOnly: (line: GitCommit) => boolean
  dryRun: boolean
}

/** Without pull request, a feature can be several commits that tell the same: a pull request, squashed ones included (`(#12)`), and a breaking change are always told */
function isMergeable(line: GitCommit): boolean {
  return !isPullRequestCommit(line) && !/\([#!]\d+\)/.test(line.message) && !line.isBreaking
}

/** One call: the texts of the lines, the ones the model left out or wrote badly have none */
async function writeLines({ config, lines, paths, context, noteName, forbidden, isSummaryOnly, dryRun }: AIReleaseNoteOptions, { instruction = '', canMerge = true } = {}): Promise<Map<GitCommit, AIEntryText> | undefined> {
  const subject = `the release note ${noteName}`
  const provider = getAIProvider(config)
  const systemPrompt = getSystemPrompt(config, forbidden)
  const { prompt, changes } = await buildEntriesPrompt({
    config,
    lines,
    packagePath: config.cwd,
    codePaths: paths,
    context,
    maxPromptSize: provider.maxPromptSize === undefined
      ? undefined
      : provider.maxPromptSize - Buffer.byteLength(instruction),
    isSummaryOnly,
    isMergeable: line => canMerge && isMergeable(line),
  })
  const request = { systemPrompt, prompt: `${prompt}${instruction}`, isComplete: true }
  reportAIInput({ subject, systemPrompt, prompt: request.prompt })

  if (dryRun && !isAIPreviewEnabled()) {
    simulateRewrite({ subject, provider: provider.name, changes })
    return undefined
  }

  const output = await rewrite({ subject, config, changes, request })
  reportDetail(`AI output of ${subject}`, output)

  const texts = parseEntries({ output, prompt, lines, config, canOmit: true })
  for (const [line, sameAs] of parseSameEntries({ output, lines, texts, isMergeable: line => canMerge && isMergeable(line) })) {
    if (sameAs) {
      texts.set(line, { summary: '', points: [], omitted: true, sameAs })
    }
    // Told by nothing: its raw text
    else {
      texts.delete(line)
    }
  }
  for (const [line, text] of texts) {
    if (isSummaryOnly(line)) {
      texts.set(line, { ...text, points: [] })
    }
  }
  return texts
}

/**
 * The second try, in one call: the texts with a forbidden term, and the changes
 * without a usable one. When it fails too, a term left stops the release, and a
 * change without text keeps the one of its author.
 */
async function writeAgain(options: AIReleaseNoteOptions, texts: Map<GitCommit, AIEntryText>): Promise<void> {
  const { lines, forbidden, noteName } = options
  const getFound = (line: GitCommit) => {
    const text = texts.get(line)
    return text
      ? getForbiddenTexts(text, forbidden)
      : []
  }
  const refused = lines.filter(line => !texts.has(line) || getFound(line).length > 0)
  if (refused.length === 0) {
    return
  }

  const found = [...new Set(refused.flatMap(getFound))].map(text => `"${text}"`).join(', ')
  // A text can tell other changes too, not sent again
  const previous = refused.flatMap((line, index) => {
    const text = texts.get(line)
    return text
      ? `${index + 1}: ${[text.summary, ...text.points].join(' - ')}`
      : []
  })

  reportProgress(`Writing ${plural(refused.length, 'change')} of the release note ${noteName} again: a forbidden term, or no usable text`, { ai: true })
  const again = await writeLines({ ...options, lines: refused }, {
    canMerge: false,
    instruction: [
      '',
      'This is a second try: write a text for each of these changes, none is empty nor told by another one.',
      found && `Your previous texts had terms that the system prompt forbids: ${found}. Write them without these terms, even when they are the name of an option or a command: describe it instead, and keep all that they tell:\n${previous.join('\n')}`,
    ].filter((part, index) => index === 0 || part).join('\n\n'),
  }).catch((error: unknown) => {
    logger.warn(`The AI could not write them again: ${getErrorMessage(error)}`)
    return undefined
  })

  for (const [line, text] of again ?? []) {
    // Never left out at the second try: another change can be told by this one
    if (!text.omitted) {
      texts.set(line, text)
    }
  }
}

/**
 * The texts of the changes of a note, one call for all of them, then one more
 * for the ones to write again. Undefined when the AI is simulated (dry
 * run) or failed with `ai.fallback: 'raw'`: the note keeps the text of the authors.
 */
export async function generateAIReleaseNote(options: AIReleaseNoteOptions): Promise<{ texts?: Map<GitCommit, AIEntryText>, isSimulated: boolean }> {
  const { config, lines, noteName } = options
  if (lines.length === 0) {
    return { isSimulated: false }
  }

  try {
    const texts = await writeLines(options)
    if (!texts) {
      return { isSimulated: true }
    }
    await writeAgain(options, texts)
    if (texts.size === 0) {
      throw new Error('the model wrote none of the changes')
    }
    if (texts.size < lines.length) {
      logger.warn(`The AI wrote no usable text for ${plural(lines.length - texts.size, 'change')} of the release note ${noteName}: the raw text is used`)
    }

    // Named, so someone can see what is not told
    const merged = lines.filter(line => texts.get(line)?.sameAs)
    if (merged.length > 0) {
      const titles = merged.map(line => `- ${line.description} (told by: ${texts.get(line)!.sameAs!.description})`).join('\n')
      logger.info(`The AI told ${plural(merged.length, 'commit')} of the release note ${noteName} with another one:\n${titles}`)
    }
    const omitted = lines.filter(line => texts.get(line)?.omitted && !texts.get(line)?.sameAs)
    if (omitted.length > 0) {
      const titles = omitted.map(line => `- ${line.description}`).join('\n')
      logger.info(`The AI left ${plural(omitted.length, 'change')} out of the release note ${noteName}, invisible to the users:\n${titles}`)
    }

    return { texts, isSimulated: false }
  }
  catch (error) {
    if (config.ai.fallback === 'fail') {
      throw new Error(`AI generation failed: ${getErrorMessage(error)}`, { cause: error })
    }
    logger.warn(`AI generation failed, the release note ${noteName} keeps the titles of the changes: ${getErrorMessage(error)}`)
    return { isSimulated: false }
  }
}
