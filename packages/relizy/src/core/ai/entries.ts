import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import type { AIChangelogLines, AIChanges } from './changes'
import type { AIReleaseContext } from './prompts'
import { Buffer } from 'node:buffer'
import { buildChangelogBody, getCommitChangedFiles, redactSecretsInText, resolveReleasedPackagePaths, stripNameStatus } from '@relizy/core'
import { getPrivatePackagesMode } from '../repo'
import { cut, escapeAttribute, escapeTags, explainLines, getAIChanges, isListed, isPullRequestCommit } from './changes'
import { removeForeignLinks } from './links'
import { formatReleaseContext } from './prompts'

/**
 * The changes of a changelog rewritten one by one: the model only writes a
 * summary and points, relizy renders the sections, the scopes, the references
 * and the code blocks around them, so none can be lost, moved nor invented
 */

/** More than that, a change is not summed up */
const MAX_POINTS = 6
/** Longer than that, a text is not one of a changelog: the raw one is kept */
const MAX_SUMMARY_LENGTH = 500
/** With the links that are left out */
const MAX_RAW_TEXT_LENGTH = 4 * MAX_SUMMARY_LENGTH
/** The messages of the commits of a pull request, in bytes */
const MAX_COMMITS_SIZE = 6000
/** The messages of every pull request */
const MAX_ALL_COMMITS_SIZE = 40_000

const TRAILERS_REGEX = /^(?:co-authored-by|signed-off-by|refs?|closes|fixes|resolves):? .*$/gim
const CODE_BLOCK_REGEX = /^( *)```[^\n]*\n[\s\S]*?^\1```[ \t]*$/gm

/** A change rewritten */
interface AIEntryText {
  summary: string
  points: string[]
  /** Not written: the AI is not called in dry run */
  simulated?: boolean
  /** Written empty on purpose (the guidelines of the project ask it): the change is left out */
  omitted?: boolean
  /** Left out too: this change, which is written, tells it */
  sameAs?: GitCommit
}

/** The body of a commit, as its author wrote it */
function getBody(commit: GitCommit, config: ResolvedRelizyConfig): string {
  return config.changelog.includeCommitBody
    ? stripNameStatus(commit.body ?? '').replaceAll(TRAILERS_REGEX, '').trim()
    : ''
}

function getMembers(line: GitCommit): GitCommit[] {
  return isPullRequestCommit(line)
    ? line.commits
    : [line]
}

/** The messages of the commits a line groups: what their author says they do */
function getCommitMessages(line: GitCommit, config: ResolvedRelizyConfig): string {
  const members = getMembers(line)

  const isSingle = members.length === 1

  // The title of a pull request can say something else than its single commit
  return !isSingle || members[0]!.description !== line.description
    ? redactSecretsInText(members.map(commit => [
        `- ${commit.message}`,
        // The body of a single commit is the one of its line
        !isSingle && getBody(commit, config),
      ].filter(Boolean).join('\n')).join('\n'))
    : ''
}

function formatEntry({ line, id, config, commitsSize, explanation, isSummaryOnly, isMergeable }: {
  line: GitCommit
  id: number
  config: ResolvedRelizyConfig
  commitsSize: number
  explanation: string
  isSummaryOnly?: boolean
  isMergeable?: boolean
}): string {
  const body = getBody(line, config)
  const commits = cut(getCommitMessages(line, config), commitsSize)
  const attributes = [
    `id="${id}"`,
    `type="${escapeAttribute(line.type)}"`,
    line.scope && `scope="${escapeAttribute(line.scope)}"`,
    line.isBreaking && 'breaking="true"',
    isSummaryOnly && 'points="none"',
    isMergeable && 'commit="true"',
  ].filter(Boolean).join(' ')

  return [
    `<change ${attributes}>`,
    `<title>${escapeTags(line.description)}</title>`,
    body && `<body>\n${escapeTags(body)}\n</body>`,
    commits && `<commits>\n${escapeTags(commits)}\n</commits>`,
    explanation,
    '</change>',
  ].filter(Boolean).join('\n')
}

/** The prompt of the lines of a changelog, with what explains them */
export async function buildEntriesPrompt({ config, lines, packagePath, codePaths, context, maxPromptSize, isSummaryOnly, isMergeable }: AIChangelogLines & {
  config: ResolvedRelizyConfig
  context?: AIReleaseContext
  maxPromptSize?: number
  /** The lines written without points */
  isSummaryOnly?: (line: GitCommit) => boolean
  /** The lines the model can tell with another one */
  isMergeable?: (line: GitCommit) => boolean
}): Promise<{ prompt: string, changes?: AIChanges }> {
  const commitsSize = Math.min(MAX_COMMITS_SIZE, Math.floor(MAX_ALL_COMMITS_SIZE / Math.max(1, lines.length)))
  const wrap = (entries: string[]) => `${formatReleaseContext(context)}<changes>\n${entries.join('\n')}\n</changes>\n\nWrite each change again per the rules in the system prompt: one <change id="..."> element per change, ids 1 to ${lines.length}, each with its <summary> then its <point> elements if any, nothing else.`
  const format = (line: GitCommit, index: number, explanation = '') => formatEntry({
    line,
    id: index + 1,
    config,
    commitsSize,
    explanation,
    isSummaryOnly: isSummaryOnly?.(line),
    isMergeable: isMergeable?.(line),
  })
  const explained = await explainLines({
    config,
    changelogs: [
      { lines, packagePath, codePaths },
    ],
    maxPromptSize,
    promptSize: Buffer.byteLength(wrap(lines.map((line, index) => format(line, index)))),
  })
  const prompt = wrap(explained.map(({ line, text }, index) => format(line, index, text)))

  return {
    prompt,
    changes: getAIChanges(explained, prompt),
  }
}

/** The lines of a changelog the model writes */
export function getListedLines({ lines }: AIChangelogLines, config: ResolvedRelizyConfig): GitCommit[] {
  return lines.filter(line => isListed(line, config))
}

/** The directories of the packages the changelogs of a release are about */
export function getEntryPackages(config: ResolvedRelizyConfig): string[] {
  return resolveReleasedPackagePaths({
    cwd: config.cwd,
    patterns: config.monorepo?.packages,
    ignored: config.monorepo?.ignored,
    privatePackages: getPrivatePackagesMode(config),
  })
}

/**
 * Identifies the change of a line across the changelogs of a release: the root
 * one and the one of its package tell the same. Undefined when it changes several
 * packages, whose changelogs each tell their part.
 */
export function getEntryKey(line: GitCommit, packages: string[]): string | undefined {
  const getPackages = (commit: GitCommit) => packages.filter(path => getCommitChangedFiles(commit).some(file => file.startsWith(`${path}/`)))
  const members = getMembers(line).map(commit => ({
    hash: commit.hash ?? commit.shortHash,
    packages: getPackages(commit),
  }))
  const changed = new Set(members.flatMap(member => member.packages))

  return changed.size === 1
    ? JSON.stringify([
        line.description,
        [...changed],
        members.filter(member => member.packages.length > 0).map(member => member.hash).toSorted(),
      ])
    : undefined
}

/** One line, without the markdown that would break the one around it; empty when it cannot be kept */
function cleanText(text: string, source: string): string {
  // Beyond what is kept, whatever its links
  if (text.length > MAX_RAW_TEXT_LENGTH) {
    return ''
  }

  const line = text
    .replaceAll(/```[^\n]*/g, '')
    .split('\n')
    .map(part => part.trim())
    .join(' ')
    .trim()
    .replace(/^(?:[-*]|#{1,6}) /, '')

  // The links last, on the text as it is rendered
  return (removeForeignLinks(line, source) ?? '')
    .trim()
    .replace(/(?: ?:|(?<!\.)\.)$/, '')
}

/**
 * True when the text calls a function its author never names: seen in the code
 * only, it is internal more often than not
 */
function namesUnknownFunction(text: string, source: string): boolean {
  // In code only: "option(s)" is a word
  const code = [
    ...text.matchAll(/`([^`]+)`/g),
  ].map(([, span]) => span!)

  return code.flatMap(span => span.split('(').slice(0, -1)).some((before) => {
    const name = /[\w$]{1,100}$/.exec(before)?.[0]

    return name !== undefined && !source.includes(name)
  })
}

// `<change id="2"/>` is a change written empty
const ENTRY_OUTPUT_REGEX = /<change\s+id="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/change>)/g
const SUMMARY_REGEX = /<summary>([\s\S]*?)<\/summary>/
const POINT_REGEX = /<point>([\s\S]*?)<\/point>/g
const EMPTY_ELEMENT_REGEX = /<(summary|point)>\s*<\/\1>/g

/** The text of a change, checked against what its author wrote; undefined to keep the raw one */
function parseEntry(output: string, source: string, canOmit: boolean): AIEntryText | undefined {
  if (!output.replaceAll(EMPTY_ELEMENT_REGEX, '').trim()) {
    return canOmit
      ? { summary: '', points: [], omitted: true }
      : undefined
  }

  const summary = cleanText(SUMMARY_REGEX.exec(output)?.[1] ?? '', source)
  if (!summary || summary.length > MAX_SUMMARY_LENGTH || namesUnknownFunction(summary, source)) {
    return undefined
  }

  const points = [
    ...output.matchAll(POINT_REGEX),
  ]
    .map(([, point]) => cleanText(point!, source))
    .filter(point => point && point.length <= MAX_SUMMARY_LENGTH && !namesUnknownFunction(point, source))
    .slice(0, MAX_POINTS)

  return { summary, points }
}

/** The texts of the output of the model, by line; a line it left out has none, one it wrote empty is `omitted` */
export function parseEntries({ output, prompt, lines, config, canOmit = false }: {
  output: string
  /** What the model received: the descriptions of the pull requests are the words of their author too */
  prompt: string
  lines: GitCommit[]
  config: ResolvedRelizyConfig
  /** The guidelines of the project can ask to write nothing for a change: an empty one is then left out, never a breaking one */
  canOmit?: boolean
}): Map<GitCommit, AIEntryText> {
  const outputs = new Map<number, string>()
  for (const [, id, text] of output.matchAll(ENTRY_OUTPUT_REGEX)) {
    // The first text of a change is the one asked
    if (!outputs.has(Number(id))) {
      outputs.set(Number(id), text ?? '')
    }
  }
  const descriptions = new Map([
    ...prompt.matchAll(/<change id="(\d+)"[\s\S]*?\n<\/change>/g),
  ].map(([change, id]) => [
    Number(id),
    /<description>([\s\S]*?)<\/description>/.exec(change)?.[1] ?? '',
  ]))

  return new Map(lines.flatMap((line, index) => {
    const source = [
      line.description,
      getBody(line, config),
      ...getMembers(line).flatMap(commit => [
        commit.message,
        getBody(commit, config),
      ]),
      descriptions.get(index + 1) ?? '',
    ].join('\n')
    const output = outputs.get(index + 1)
    const text = output === undefined
      ? undefined
      : parseEntry(output, source, canOmit && !line.isBreaking)

    return text
      ? [
          [line, text] as const,
        ]
      : []
  }))
}

/**
 * The changes the model tells with another one (`<change id="3" same="1"/>`),
 * by line. Only between two lines that can be, of the same type or a repair told by
 * its feature, when the other one is written; undefined when what the model
 * answered is not one of these.
 */
export function parseSameEntries({ output, lines, texts, isMergeable }: {
  output: string
  lines: GitCommit[]
  texts: Map<GitCommit, AIEntryText>
  isMergeable: (line: GitCommit) => boolean
}): Map<GitCommit, GitCommit | undefined> {
  const targets = new Map<GitCommit, GitCommit | undefined>()
  const seen = new Set<string>()
  for (const [tag, id] of output.matchAll(/<change\s+id="(\d+)"[^>]*>/g)) {
    // Whatever is in it: `same="#1"` names no change, it is not one left out
    const same = /\ssame\s*=\s*["']?([^"'\s>]*)/.exec(tag)?.[1]
    const line = lines[Number(id) - 1]
    if (same !== undefined && line && !seen.has(id!) && texts.get(line)?.omitted) {
      targets.set(line, lines[Number(same) - 1])
    }
    seen.add(id!)
  }

  return new Map([...targets.keys()].map((line) => {
    // The third one says the second one, which says the first one
    const visited = new Set([line])
    let target = targets.get(line)
    while (target && targets.has(target) && !visited.has(target)) {
      visited.add(target)
      target = targets.get(target)
    }
    const isValid = target !== undefined
      && !visited.has(target)
      && [line, target].every(isMergeable)
      && (target.type === line.type || (line.type === 'fix' && target.type === 'feat'))
      && texts.has(target)
      && !texts.get(target)!.omitted

    return [line, isValid
      ? target
      : undefined]
  }))
}

/** The line as rendered: its summary, then its points and the code blocks of its body */
export function applyText(line: GitCommit, { summary, points }: AIEntryText, body: string): GitCommit {
  const blocks = body.match(CODE_BLOCK_REGEX) ?? []

  return {
    ...line,
    description: summary,
    body: [
      points.map(point => `- ${point}`).join('\n'),
      ...blocks,
    ].filter(Boolean).join('\n\n'),
  }
}

/** The changelog of the lines with their texts. A line without text keeps its raw one, an omitted one is left out. */
export function renderEntries({ lines, texts, config }: { lines: GitCommit[], texts: Map<GitCommit, AIEntryText>, config: ResolvedRelizyConfig }): string {
  const commits = lines.filter(line => !texts.get(line)?.omitted).map((line) => {
    const text = texts.get(line)
    if (text) {
      return applyText(line, text, getBody(line, config))
    }

    // Its body is rendered as it would be without AI
    return config.changelog.includeCommitBody
      ? line
      : { ...line, body: '' }
  })

  return buildChangelogBody({
    commits,
    types: config.types,
    repo: config.repo,
    // The points are the body of their line
    includeCommitBody: true,
  // A line with a body ends with a blank line, and a section starts with one
  }).replaceAll(/\n{3,}/g, '\n\n')
}

export type { AIEntryText }
