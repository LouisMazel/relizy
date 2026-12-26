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
  /** Only the code of these directories, instead of the one of `packagePath`: a release note tells several packages */
  codePaths?: string[]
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
/** Of the files whose diff is too large */
const MAX_AROUND_SIZE = 2000

/** The text of contributors cannot close or open the tags of the prompt */
export function escapeTags(text: string): string {
  return text.replaceAll(/<(?=\/?(?:changes?|title|body|commits|diff|files|description|changelog|release|release-context)\b)/gi, '&lt;')
}

export function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function getSize(text: string): number {
  return Buffer.byteLength(text)
}

/** Cut on a character, never inside one */
export function cut(text: string, maxSize: number): string {
  return getSize(text) <= maxSize
    ? text
    : `${Buffer.from(text).subarray(0, maxSize).toString('utf8').replace(/�$/, '')}\n[cut]`
}

/** The element of a line keeps its size */
function cutTitle(title: string): string {
  const characters = [...title]

  return characters.length > 120
    ? `${characters.slice(0, 120).join('')}…`
    : title
}

export function isPullRequestCommit(line: GitCommit): line is PullRequestCommit {
  return 'pullRequest' in line
}

/** The line is in the changelog: its type has a section */
export function isListed(line: GitCommit, config: ResolvedRelizyConfig): boolean {
  return typeof config.types[line.type] === 'object'
}

/** As shown in the changelog: the pull requests and the issues, else the hash */
function getReference(line: GitCommit): string {
  const references = line.references.filter(({ type }) => type !== 'hash')

  return references.length > 0
    ? references.map(({ value }) => value).join(' ')
    : line.shortHash
}

/** The first files, within a size */
function formatFiles(files: string[], maxSize: number): string {
  const listed: string[] = []
  let size = 0
  for (const file of files.slice(0, MAX_LISTED_FILES)) {
    size += getSize(file) + 1
    if (size > maxSize) {
      break
    }
    listed.push(file)
  }

  return [
    ...listed,
    ...(files.length > listed.length
      ? [`and ${files.length - listed.length} more`]
      : []),
  ].join('\n')
}

/** The code of a line: the diff that fits, and the files whose diff does not */
function formatCode({ line, config, packagePath, codePaths, maxSize }: { line: GitCommit, config: ResolvedRelizyConfig, packagePath: string, codePaths?: string[], maxSize: number }): string {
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
    path: (codePaths ?? [packagePath])
      .filter(directory => directory !== config.cwd)
      .map(directory => getPosixRelativePath(config.cwd, directory)),
    exclude: [
      ...(typeof includeDiff === 'object' && includeDiff.exclude) || [],
      // The packages of the other groups have their own changelogs
      ...(config.monorepo?.ignored ?? []).map(pattern => `${pattern}/**`),
    ],
    maxSize,
  })
  if (!code) {
    return ''
  }

  // The diff has most of the size
  const around = Math.min(MAX_AROUND_SIZE, maxSize / 8)

  return [
    code.diff && `<diff>\n${escapeTags(code.diff)}\n</diff>`,
    code.omitted.length > 0 && `<files note="changed too, their diff is too large">\n${escapeTags(formatFiles(code.omitted, around))}\n</files>`,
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

async function formatDescription(line: GitCommit, config: ResolvedRelizyConfig, maxSize: number): Promise<string> {
  if (!config.ai.includePrDescription || !isPullRequestCommit(line)) {
    return ''
  }

  const description = redactSecretsInText(await getPullRequestDescription(config, line.pullRequest) ?? '')

  return description
    ? `<description>\n${escapeTags(cut(description, Math.min(MAX_DESCRIPTION_SIZE, maxSize)))}\n</description>`
    : ''
}

/** What explains a line, within a size: its description first, then the code that fits */
async function explainLine({ line, config, packagePath, codePaths, maxSize }: { line: GitCommit, config: ResolvedRelizyConfig, packagePath: string, codePaths?: string[], maxSize: number }): Promise<string> {
  // Half of the size at most: the code tells more
  const description = await formatDescription(line, config, config.ai.includeDiff
    ? maxSize / 2
    : maxSize)
  const size = maxSize - getSize(description) - 1
  let codeSize = size
  let code = ''

  // What is around the diff (the files, the escaped tags) can exceed the size: a shorter diff then
  while (config.ai.includeDiff && codeSize >= MIN_CHANGE_SIZE) {
    code = formatCode({
      line,
      config,
      packagePath,
      codePaths,
      maxSize: codeSize,
    })
    if (getSize(code) <= size) {
      break
    }
    codeSize -= Math.max(getSize(code) - size, MIN_CHANGE_SIZE)
    code = ''
  }

  return [description, code].filter(Boolean).join('\n')
}

interface AIExplainedLine {
  line: GitCommit
  /** Empty when nothing explains it, or nothing fits */
  text: string
}

/** What is around the text of a line: its element */
const ELEMENT_SIZE = 250

/**
 * The code and the descriptions of the lines of changelogs, within the size of a
 * call (`ai.includeDiff.maxSize`, and what the provider accepts): each line gets
 * an equal share of what is left. Every line is returned, in their order.
 */
export async function explainLines({ config, changelogs, maxPromptSize, promptSize }: {
  config: ResolvedRelizyConfig
  changelogs: AIChangelogLines[]
  /** The largest prompt of the provider, in bytes */
  maxPromptSize?: number
  /** The size of the prompt without what explains the lines */
  promptSize: number
}): Promise<AIExplainedLine[]> {
  const { includeDiff, includePrDescription } = config.ai
  const entries = changelogs.flatMap(({ lines, packagePath, codePaths }) => lines.map(line => ({ line, packagePath, codePaths })))

  if (!includeDiff && !includePrDescription) {
    return entries.map(({ line }) => ({ line, text: '' }))
  }
  if (includePrDescription) {
    warnWithoutGroupByPr(config)
  }

  const maxSize = (typeof includeDiff === 'object' && includeDiff.maxSize) || DEFAULT_MAX_SIZE
  let left = Math.min(maxSize, maxPromptSize === undefined
    ? Number.POSITIVE_INFINITY
    : maxPromptSize - promptSize)
  const explained: AIExplainedLine[] = []

  // Without its code, a commit has nothing to explain: it takes no share
  const canExplain = (line: GitCommit) => Boolean(includeDiff) || isPullRequestCommit(line)
  // Too many descriptions for all: the first ones still have a useful size
  const minShare = includeDiff
    ? 0
    : MIN_CHANGE_SIZE
  let waiting = entries.filter(({ line }) => canExplain(line)).length

  for (const { line, packagePath, codePaths } of entries) {
    if (!canExplain(line)) {
      explained.push({ line, text: '' })
      continue
    }

    const equalShare = Math.min(MAX_CHANGE_SIZE, Math.floor(left / waiting)) - ELEMENT_SIZE
    const share = Math.min(Math.max(equalShare, minShare), left - ELEMENT_SIZE)
    waiting -= 1
    const text = share >= MIN_CHANGE_SIZE
      ? await explainLine({
          line,
          config,
          packagePath,
          codePaths,
          maxSize: share,
        })
      : ''

    if (text) {
      left -= getSize(text) + ELEMENT_SIZE
    }
    explained.push({ line, text })
  }

  return explained
}

/** The changes explained, for the output; undefined when there is none */
export function getAIChanges(explained: AIExplainedLine[], text: string): AIChanges | undefined {
  const changes = explained.filter(entry => entry.text)

  return changes.length > 0
    ? {
        text,
        count: changes.length,
        size: changes.reduce((size, entry) => size + getSize(entry.text), 0),
      }
    : undefined
}

/**
 * What explains the lines, next to a changelog rewritten as a whole: each one
 * with the reference and the title of its line
 */
export async function getChangelogChanges(options: Parameters<typeof explainLines>[0]): Promise<AIChanges | undefined> {
  const { config, changelogs } = options
  const explained = await explainLines({
    ...options,
    changelogs: changelogs.map(changelog => ({ ...changelog, lines: changelog.lines.filter(line => isListed(line, config)) })),
  })
  const text = explained
    .filter(entry => entry.text)
    .map(entry => `<change ref="${escapeAttribute(getReference(entry.line))}" title="${escapeAttribute(cutTitle(entry.line.description))}">\n${entry.text}\n</change>`)
    .join('\n')

  return getAIChanges(explained, text)
}

/** `the code of 12 changes, 34 kB`, for the output */
export function describeAIChanges(changes: AIChanges): string {
  return `${changes.count} ${changes.count === 1
    ? 'change'
    : 'changes'} explained, ${Math.max(1, Math.round(changes.size / 1000))} kB`
}
