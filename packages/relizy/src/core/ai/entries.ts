import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import type { AIChangelogLines, AIChanges } from './changes'
import type { AIReleaseContext } from './prompts'
import { Buffer } from 'node:buffer'
import { buildChangelogBody, stripNameStatus } from '@relizy/core'
import { escapeAttribute, escapeTags, explainLines, getAIChanges, isListed } from './changes'
import { formatReleaseContext } from './prompts'

/**
 * The changes of a changelog rewritten one by one: the model only writes their
 * text, relizy renders the sections, the scopes, the references and the code
 * blocks around it, so none can be lost, moved nor invented
 */

/** Longer than that, a text is not one of a changelog: the raw one is kept */
const MAX_TEXT_LENGTH = 3000

const TRAILERS_REGEX = /^(?:co-authored-by|signed-off-by|refs?|closes|fixes|resolves):? .*$/gim
const CODE_BLOCK_REGEX = /^( *)```[^\n]*\n[\s\S]*?^\1```[ \t]*$/gm

/** The body of a commit, as its author wrote it */
function getBody(line: GitCommit, config: ResolvedRelizyConfig): string {
  return config.changelog.includeCommitBody
    ? stripNameStatus(line.body ?? '').replaceAll(TRAILERS_REGEX, '').trim()
    : ''
}

function formatEntry({ line, id, config, explanation }: { line: GitCommit, id: number, config: ResolvedRelizyConfig, explanation: string }): string {
  const body = getBody(line, config)
  const attributes = [
    `id="${id}"`,
    `type="${escapeAttribute(line.type)}"`,
    line.scope && `scope="${escapeAttribute(line.scope)}"`,
    line.isBreaking && 'breaking="true"',
  ].filter(Boolean).join(' ')

  return [
    `<change ${attributes}>`,
    `<title>${escapeTags(line.description)}</title>`,
    body && `<body>\n${escapeTags(body)}\n</body>`,
    explanation,
    '</change>',
  ].filter(Boolean).join('\n')
}

/** The prompt of the lines of a changelog, with what explains them */
export async function buildEntriesPrompt({ config, changelog, context, maxPromptSize }: {
  config: ResolvedRelizyConfig
  changelog: AIChangelogLines
  context?: AIReleaseContext
  maxPromptSize?: number
}): Promise<{ prompt: string, lines: GitCommit[], changes?: AIChanges }> {
  const lines = changelog.lines.filter(line => isListed(line, config))
  const wrap = (entries: string[]) => `${formatReleaseContext(context)}<changes>\n${entries.join('\n')}\n</changes>\n\nWrite each change again per the rules in the system prompt: one <change id="..."> element per change, ids 1 to ${lines.length}, nothing else.`
  const promptSize = Buffer.byteLength(wrap(lines.map((line, index) => formatEntry({
    line,
    id: index + 1,
    config,
    explanation: '',
  }))))
  const explained = await explainLines({
    config,
    changelogs: [changelog],
    maxPromptSize,
    promptSize,
  })
  const prompt = wrap(explained.map(({ line, text }, index) => formatEntry({
    line,
    id: index + 1,
    config,
    explanation: text,
  })))

  return {
    prompt,
    lines,
    changes: getAIChanges(explained, prompt),
  }
}

/** The links the author of a change did not write are left out: their text stays */
function removeForeignLinks(text: string, source: string): string {
  return text
    .replaceAll(/!?\[([^[\]]*)\]\(([^()]+)\)/g, (link, label: string, target: string) => source.includes(target.trim().split(/\s/)[0]!)
      ? link
      : label)
    .replaceAll(/\bhttps?:\/\/[^\s)>\]`]+/g, url => source.includes(url)
      ? url
      : '')
}

/** What the model wrote for a change, without what relizy renders around it; undefined to keep the raw text */
function cleanText(text: string, source: string): string | undefined {
  const cleaned = removeForeignLinks(text, source)
    .replaceAll(CODE_BLOCK_REGEX, '')
    .split('\n')
    // A heading would break the sections
    .map(line => line.replace(/^\s*#{1,6}\s+/, '').trimEnd())
    .join('\n')
    // A text right after a list would belong to its last item
    .replaceAll(/^([-*] .*)\n(?=[^\s*-])/gm, '$1\n\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim()
    // The first line of a single change is sometimes a bullet
    .replace(/^[-*] (?=[^\n]*$)/, '')

  return cleaned && cleaned.length <= MAX_TEXT_LENGTH
    ? cleaned
    : undefined
}

/** The line as rendered: the first line of its text, then the rest and the code blocks of its body */
function applyText(line: GitCommit, text: string, body: string): GitCommit {
  const [first = '', ...rest] = text.split('\n')
  const blocks = body.match(CODE_BLOCK_REGEX) ?? []

  return {
    ...line,
    // The references come after it
    description: first.trim().replace(/(?: ?:|(?<!\.)\.)$/, ''),
    body: [
      rest.join('\n').trim(),
      ...blocks,
    ].filter(Boolean).join('\n\n'),
  }
}

const ENTRY_OUTPUT_REGEX = /<change\s+id="(\d+)"[^>]*>([\s\S]*?)<\/change>/g

/**
 * The changelog of the lines with the texts of the output of the model. A line
 * without text keeps its raw one, `missing` tells how many.
 */
export function renderEntries({ output, lines, config }: { output: string, lines: GitCommit[], config: ResolvedRelizyConfig }): { body: string, missing: number } {
  const texts = new Map<number, string>()
  for (const [, id, text] of output.matchAll(ENTRY_OUTPUT_REGEX)) {
    // The first text of a change is the one asked
    if (!texts.has(Number(id))) {
      texts.set(Number(id), text!)
    }
  }
  let missing = 0

  const commits = lines.map((line, index) => {
    const body = getBody(line, config)
    const text = cleanText(texts.get(index + 1) ?? '', `${line.description}\n${body}`)
    if (!text) {
      missing++
      // Its body is rendered as it would be without AI
      return config.changelog.includeCommitBody
        ? line
        : { ...line, body: '' }
    }

    return applyText(line, text, body)
  })

  return {
    // A text of several lines ends with a blank line, and a section starts with one
    body: buildChangelogBody({
      commits,
      types: config.types,
      repo: config.repo,
      // The text of the model can have several lines
      includeCommitBody: true,
    }).replaceAll(/\n{3,}/g, '\n\n'),
    missing,
  }
}
