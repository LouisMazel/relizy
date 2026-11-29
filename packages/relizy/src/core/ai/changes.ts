import type { GitCommit, PullRequestCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import { Buffer } from 'node:buffer'
import { logger } from '@maz-ui/node'
import { getPosixRelativePath, readChangedCode, redactSecretsInText } from '@relizy/core'
import { getRunState } from '../events'
import { getPullRequestDescription } from '../pull-requests'

/**
 * What explains the changes of a changelog to the model, next to it: their code
 * (`ai.includeDiff`) and the description of their pull request
 * (`ai.includePrDescription`), each tied to its line by its reference
 */

/** The lines of a changelog, as rendered */
export interface AIChangelogLines {
  lines: GitCommit[]
  /** Directory of the package of the changelog, the root of the repository otherwise */
  packagePath: string
}

export interface AIChanges {
  text: string
  /** The changes explained */
  count: number
  /** Size of the text, in bytes */
  size: number
}

/** About 25k tokens */
const DEFAULT_MAX_SIZE = 100_000
/** A large change never takes the whole budget */
const MAX_CHANGE_SIZE = 20_000
/** Below, a diff explains nothing */
const MIN_CHANGE_SIZE = 500
const MAX_DESCRIPTION_SIZE = 4000
const MAX_LISTED_FILES = 50

/** The text of contributors cannot close or open the tags of the prompt */
function escapeTags(text: string): string {
  return text.replaceAll(/<(?=\/?(?:changes?|commits|diff|files|description|changelog|release|release-context)\b)/gi, '&lt;')
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function getSize(text: string): number {
  return Buffer.byteLength(text)
}

/** Cut on a character, never inside one */
function cut(text: string, maxSize: number): string {
  return getSize(text) <= maxSize
    ? text
    : `${Buffer.from(text).subarray(0, maxSize).toString('utf8').replace(/�$/, '')}\n[cut]`
}

function isPullRequestCommit(line: GitCommit): line is PullRequestCommit {
  return 'pullRequest' in line
}

/** The line is in the changelog: its type has a section */
function isListed(line: GitCommit, config: ResolvedRelizyConfig): boolean {
  return typeof config.types[line.type] === 'object'
}

/** As shown in the changelog: the pull requests and the issues, else the hash */
function getReference(line: GitCommit): string {
  const references = line.references.filter(({ type }) => type !== 'hash')

  return references.length > 0
    ? references.map(({ value }) => value).join(' ')
    : line.shortHash
}

function formatFiles(files: string[]): string {
  const listed = files.slice(0, MAX_LISTED_FILES)

  return [
    ...listed,
    ...(files.length > listed.length
      ? [`and ${files.length - listed.length} more`]
      : []),
  ].join('\n')
}

/** The code of a line: the diff that fits, and the files whose diff does not */
function formatCode({ line, config, packagePath, maxSize }: { line: GitCommit, config: ResolvedRelizyConfig, packagePath: string, maxSize: number }): string {
  const pullRequest = isPullRequestCommit(line)
    ? line.pullRequest
    : undefined
  const commits = (isPullRequestCommit(line)
    ? line.commits
    : [line]).flatMap(({ hash }) => hash ?? [])
  const includeDiff = config.ai.includeDiff
  const code = readChangedCode({
    commits,
    pullRequest,
    cwd: config.cwd,
    path: packagePath === config.cwd
      ? undefined
      : getPosixRelativePath(config.cwd, packagePath),
    exclude: typeof includeDiff === 'object'
      ? includeDiff.exclude
      : undefined,
    maxSize,
  })
  if (!code) {
    return ''
  }

  // Without its whole diff, the messages of the commits tell what a pull request is made of
  const messages = code.omitted.length > 0 && isPullRequestCommit(line)
    ? redactSecretsInText(line.commits.map(({ message }) => `- ${message}`).join('\n'))
    : ''

  return [
    code.diff && `<diff>\n${escapeTags(code.diff)}\n</diff>`,
    code.omitted.length > 0 && `<files note="changed too, their diff is too large">\n${escapeTags(formatFiles(code.omitted))}\n</files>`,
    messages && `<commits>\n${escapeTags(cut(messages, MAX_CHANGE_SIZE / 10))}\n</commits>`,
  ].filter(Boolean).join('\n')
}

const DESCRIPTIONS_WARNED = Symbol('descriptions without groupByPr')

/** A description does not match a single commit: it needs a line per pull request */
function warnWithoutGroupByPr(config: ResolvedRelizyConfig): void {
  const isGrouped = config.changelog.groupByPr || config.monorepo?.groups?.some(group => group.changelog?.groupByPr)
  const warned = getRunState(DESCRIPTIONS_WARNED, () => ({ done: false }))

  if (!isGrouped && !warned.done) {
    warned.done = true
    logger.warn('ai.includePrDescription needs changelog.groupByPr: the descriptions of the pull requests are not sent to the AI')
  }
}

async function formatDescription(line: GitCommit, config: ResolvedRelizyConfig): Promise<string> {
  if (!config.ai.includePrDescription || !isPullRequestCommit(line)) {
    return ''
  }

  const description = redactSecretsInText(await getPullRequestDescription(config, line.pullRequest) ?? '')

  return description
    ? `<description>\n${escapeTags(cut(description, MAX_DESCRIPTION_SIZE))}\n</description>`
    : ''
}

/**
 * The code and the descriptions of the lines of changelogs, within the size of a
 * call (`ai.includeDiff.maxSize`, and what the provider accepts): each change gets
 * an equal share of what is left. Undefined when both are off, or nothing is found.
 */
export async function getAIChanges({ config, changelogs, maxPromptSize, promptSize }: {
  config: ResolvedRelizyConfig
  changelogs: AIChangelogLines[]
  /** The largest prompt of the provider, in bytes */
  maxPromptSize?: number
  /** The size of the prompt without the changes */
  promptSize: number
}): Promise<AIChanges | undefined> {
  const { includeDiff, includePrDescription } = config.ai
  if (!includeDiff && !includePrDescription) {
    return undefined
  }
  if (includePrDescription) {
    warnWithoutGroupByPr(config)
  }

  const changes = changelogs.flatMap(({ lines, packagePath }) => lines
    .filter(line => isListed(line, config))
    .map(line => ({ line, packagePath })))
  const maxSize = (typeof includeDiff === 'object' && includeDiff.maxSize) || DEFAULT_MAX_SIZE
  let left = Math.min(maxSize, maxPromptSize === undefined
    ? Number.POSITIVE_INFINITY
    : maxPromptSize - promptSize)
  const blocks: string[] = []

  for (const [index, { line, packagePath }] of changes.entries()) {
    const share = Math.min(MAX_CHANGE_SIZE, Math.floor(left / (changes.length - index)))
    const open = `<change ref="${escapeAttribute(getReference(line))}" title="${escapeAttribute(line.description)}">`
    const description = await formatDescription(line, config)
    const codeSize = share - getSize(description) - getSize(open)
    const code = includeDiff && codeSize >= MIN_CHANGE_SIZE
      ? formatCode({
          line,
          config,
          packagePath,
          maxSize: codeSize,
        })
      : ''

    // What is around the diff (the files, the messages, the escaped tags) can exceed the share
    const block = [
      [description, code],
      [description],
      [code],
    ]
      .map(parts => parts.filter(Boolean))
      .filter(parts => parts.length > 0)
      .map(parts => [open, ...parts, '</change>'].join('\n'))
      .find(text => getSize(text) + 1 <= Math.min(left, share * 1.2))

    if (block) {
      blocks.push(block)
      left -= getSize(block) + 1
    }
  }

  const text = blocks.join('\n')

  return text
    ? {
        text,
        count: blocks.length,
        size: getSize(text),
      }
    : undefined
}

/** `the code of 12 changes, 34 kB`, for the output */
export function describeAIChanges(changes: AIChanges): string {
  return `${changes.count} ${changes.count === 1
    ? 'change'
    : 'changes'} explained, ${Math.max(1, Math.round(changes.size / 1000))} kB`
}
