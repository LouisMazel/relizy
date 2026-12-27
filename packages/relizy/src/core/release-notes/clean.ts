import type { RepoConfig } from '@relizy/core'
import type { Nodes } from 'mdast'
import { getNodes } from '../ai/links'
import { parseMarkdown } from '../parse-markdown'

/**
 * The texts of the authors and of the AI without what only the repository
 * understands: its links, its pull requests and its hashes. Read by a markdown
 * parser, so the code stays as it is.
 */

/** Stands for a reference taken out: the parentheses around it go with it */
const REMOVED = '\uE000'
const REFERENCE = String.raw`(?:[\w.-]+\/[\w.-]+)?[#!]\d+|(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{7,40}|${REMOVED}`
const KEYWORD = String.raw`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|see)`
/** `#12, #13 and #14`, `#12, closes #13` */
const REFERENCES = String.raw`(?:${REFERENCE})(?:(?:\s*,\s*(?:and\s+)?|\s+(?:(?:and|&)\s+)?)(?:${KEYWORD}:?\s+)?(?:${REFERENCE}))*`
/** ` (#12, a1b2c3d)` */
const PARENTHESES_REGEX = new RegExp(String.raw`[ \t]*\((?:${KEYWORD}:?\s+)?${REFERENCES}\)`, 'gi')
/** `Closes #12`, alone on its line */
const LINE_REGEX = new RegExp(String.raw`^${KEYWORD}:?\s+${REFERENCES}\.?$`, 'gim')
/** `, closes #12`, at the end of a title */
const END_REGEX = new RegExp(String.raw`(?:[ \t]*[,;][ \t]*|[ \t]+-[ \t]+)${KEYWORD}:?[ \t]+${REFERENCES}\.?$`, 'i')
const ONLY_REFERENCE_REGEX = new RegExp(`^(?:${REFERENCE})$`, 'i')
const URL_REGEX = /https?:\/\/[^\s<>()`"]*[^\s<>()`".,;:!?]/g

function isRepositoryUrl(url: string, repo: RepoConfig | undefined): boolean {
  if (!repo?.domain || !repo.repo) {
    return false
  }

  const path = url.replace(/^(?:https?:)?\/\/(?:www\.)?/i, '').toLowerCase()
  const base = `${repo.domain}/${repo.repo}`.toLowerCase()

  return path.startsWith(base) && /^(?:\.git)?(?:$|[/#?])/.test(path.slice(base.length))
}

interface Replacement {
  start: number
  end: number
  text: string
}

function replaceAt(text: string, node: Nodes, getText: (source: string) => string): Replacement[] {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) {
    return []
  }

  const source = text.slice(start, end)
  const replacement = getText(source)
  return replacement === source
    ? []
    : [
        { start, end, text: replacement },
      ]
}

function applyReplacements(text: string, replacements: Replacement[]): string {
  // From the end: the positions before stay right
  return replacements
    .toSorted((a, b) => b.start - a.start)
    .reduce((result, { start, end, text: replacement }) => `${result.slice(0, start)}${replacement}${result.slice(end)}`, text)
}

/** A link becomes its text, nothing when it only is a reference or its own URL */
function getLinkLabel(source: string, node: Nodes): string {
  if (node.type === 'image') {
    return node.alt ?? ''
  }
  if ((node.type !== 'link' && node.type !== 'linkReference') || !source.startsWith('[')) {
    return REMOVED
  }

  const start = node.position!.start.offset!
  const label = source.slice((node.children[0]?.position?.start.offset ?? start) - start, (node.children.at(-1)?.position?.end.offset ?? start) - start)

  return ONLY_REFERENCE_REGEX.test(label.replaceAll('`', '').trim()) || /^https?:\/\//.test(label)
    ? REMOVED
    : label
}

/** Without the links to the repository, their text is kept */
function removeRepositoryLinks(text: string, repo: RepoConfig | undefined): string {
  const nodes = getNodes(parseMarkdown(text))
  // `[the fix][1]`, with `[1]: https://...` elsewhere
  const definitions = new Set(nodes.flatMap(node => node.type === 'definition' && isRepositoryUrl(node.url, repo)
    ? [node.identifier]
    : []))

  return applyReplacements(text, nodes.flatMap((node) => {
    if (node.type === 'linkReference' && definitions.has(node.identifier)) {
      return replaceAt(text, node, source => getLinkLabel(source, node))
    }
    if ((node.type === 'link' || node.type === 'image') && isRepositoryUrl(node.url, repo)) {
      return replaceAt(text, node, source => getLinkLabel(source, node))
    }
    if (node.type === 'definition' && isRepositoryUrl(node.url, repo)) {
      return replaceAt(text, node, () => '')
    }

    return node.type === 'text'
      ? replaceAt(text, node, source => source.replaceAll(URL_REGEX, url => isRepositoryUrl(url, repo)
          ? REMOVED
          : url))
      : []
  }).filter((replacement, index, all) =>
    // The text of a link goes with the link
    !all.some((other, otherIndex) => otherIndex !== index
      && other.start <= replacement.start
      && other.end >= replacement.end
      // A bare URL is a link and its text, at the same place: the link comes first
      && (otherIndex < index || other.start !== replacement.start || other.end !== replacement.end))))
}

/** `See #4`, whose sentence goes on with the next line */
function isSentenceStart(next: string): boolean {
  const [line = ''] = next.replace(/^\n[ \t]*/, '').split('\n')
  return /^\p{Ll}/u.test(line) && !new RegExp(LINE_REGEX.source, 'i').test(line)
}

/** A title without its references */
export function removeTitleReferences(title: string, repo: RepoConfig | undefined): string {
  const masked = title.replace(URL_REGEX, url => isRepositoryUrl(url, repo) ? REMOVED : url)
  const cut = masked.replace(END_REGEX, '')

  return removeReferences(cut === masked ? title : cut, repo)
}

/** Without the `Co-authored-by: Jane <jane@example.com>` lines, wherever they are: a note is public. Without the separator GitHub writes before them too. */
export function removeCredits(text: string): string {
  let isCode = false
  const lines = text
    .split('\n')
    .filter((line) => {
      if (/^\s*(?:`{3}|~{3})/.test(line)) {
        isCode = !isCode
      }
      return isCode || !/^\s*[a-z][a-z-]*-by:/i.test(line) || !/<[^<>\s@]+@[^<>\s@]+>/.test(line)
    })
  const end = lines.findLastIndex(line => line.trim())

  return (/^\s*-{3,}\s*$/.test(lines[end] ?? '')
    ? lines.slice(0, end)
    : lines).join('\n')
}

/** The text without the links to the repository, the references between parentheses and the `Closes #12` lines */
export function removeReferences(text: string, repo: RepoConfig | undefined): string {
  const withoutLinks = removeRepositoryLinks(text, repo)

  return applyReplacements(withoutLinks, getNodes(parseMarkdown(withoutLinks)).flatMap(node => node.type === 'text'
    ? replaceAt(withoutLinks, node, source => source
        .replaceAll(LINE_REGEX, (line, offset: number, all: string) => isSentenceStart(all.slice(offset + line.length))
          ? line
          : REMOVED)
        .replaceAll(PARENTHESES_REGEX, REMOVED))
    : []))
    // An item of a list that only was a reference goes with it
    .replaceAll(new RegExp(String.raw`^[ \t]*(?:[-*+]|\d+[.)])[ \t]+${REMOVED}[ \t]*(?:\n|$)`, 'gm'), '')
    .replaceAll(new RegExp(`[ \\t]*${REMOVED}`, 'g'), '')
    .trim()
}
