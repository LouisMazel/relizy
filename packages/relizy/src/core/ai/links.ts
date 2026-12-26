import type { Nodes, Root } from 'mdast'
import { parseMarkdown } from '../parse-markdown'

/**
 * The links of the texts of the AI. The model reads the code of a change, where
 * anyone can write a URL: only the links of the author of the change are kept.
 * The texts are read by a markdown parser, as the forges read them.
 */

/** A text starts a line (a point) or follows the scope of its line (a summary): it is not read the same */
const CONTEXTS = ['', 'x ']
const URL_REGEXES = [
  /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s<>`"]+/gi,
  /\bwww\.[^\s<>`"]+/gi,
  // Some renderers link it: `//example.com`
  /(?<![:\w/])\/\/[\w-]+\.[^\s<>`"]+/g,
]
/** What follows a text on its line: its reference */
const REFERENCE_URL = 'https://relizy.dev'
const REFERENCE = ` ([1](${REFERENCE_URL}))`
/** HTML that can make a link, load something or hide the text after it */
const UNSAFE_HTML_REGEX = /=|^<[!?]|^<\/?(?:script|style|iframe|object|embed|form|svg|base|template|textarea)\b/i

/** A tag the parser reads as text, another one may not: `<img src=//x.dev>` */
const UNSAFE_TEXT_REGEX = /<[a-z][\w-]*[\s/][^<>]*\b(?:href|src|srcset|style|action|data|on[a-z]+)\s*=/i
/** More than that, a text is not one of a changelog */
const MAX_REMOVED_LINKS = 10
/** Longer, a message is not read further: its links are left out */
const MAX_SOURCE_LENGTH = 20_000

/** The nodes in the order of the text, without recursion: a message can nest thousands of quotes */
export function getNodes(tree: Root): Nodes[] {
  const nodes: Nodes[] = []
  const left: Nodes[] = [tree]

  for (let node = left.pop(); node; node = left.pop()) {
    nodes.push(node)
    if ('children' in node) {
      left.push(...node.children.toReversed())
    }
  }

  return nodes
}

/** The URL, as it is compared: without the punctuation of the sentence when it is read in a text */
function normalizeUrl(url: string): string {
  return url.replace(/\/$/, '')
}

/** The URLs written as text, in code or not linked by markdown (`ftp://`) */
function getTextUrls(text: string): string[] {
  return URL_REGEXES.flatMap(regex => [
    ...text.matchAll(regex),
  ]).map(([url]) => {
    let end = url.length
    while (end > 0 && '.,;:!?\'*_~)]}'.includes(url[end - 1]!)) {
      end--
    }

    return normalizeUrl(url.slice(0, end))
  })
}

function getAuthorUrls(source: string): Set<string> {
  return new Set(getNodes(parseMarkdown(source.slice(0, MAX_SOURCE_LENGTH))).flatMap((node) => {
    if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
      return [
        normalizeUrl(node.url),
      ]
    }
    if (node.type !== 'inlineCode' && node.type !== 'code' && node.type !== 'text') {
      return []
    }

    // Read in a text, `https://example.com/a_(b)` ends with its parenthesis or with the one of the sentence
    return getTextUrls(node.value).flatMap(url => [url, `${url})`])
  }))
}

/** The node makes a link its author did not write, or shows its URL */
function isForeign(node: Nodes, authorUrls: Set<string>): boolean {
  switch (node.type) {
    case 'link':
    case 'image':
      return !authorUrls.has(normalizeUrl(node.url))
    case 'inlineCode':
      return getTextUrls(node.value).some(url => !authorUrls.has(url))
    case 'text':
      return UNSAFE_TEXT_REGEX.test(node.value) || getTextUrls(node.value).some(url => !authorUrls.has(url))
    case 'code':
    case 'definition':
    case 'footnoteDefinition':
      return true
    case 'html':
      return UNSAFE_HTML_REGEX.test(node.value)
    default:
      return false
  }
}

/** The label of a link or an image, none for a URL linked as is */
function getLabel(text: string, node: Nodes): string | undefined {
  if (node.type === 'image') {
    return node.alt ?? ''
  }
  if (node.type !== 'link' || text[node.position?.start.offset ?? 0] !== '[') {
    return undefined
  }

  return text.slice(node.children[0]?.position?.start.offset ?? 0, node.children.at(-1)?.position?.end.offset ?? 0)
}

/** A URL alone, linked or in code */
function isLoneUrl(node: Nodes): boolean {
  return (node.type === 'link' && !node.url.startsWith('mailto:'))
    || (node.type === 'inlineCode' && /^(?:https?:\/\/|www\.)\S+$/i.test(node.value))
}

/** The text without a foreign node: its label stays, a URL alone between parentheses goes; undefined when it cannot */
function removeNode(text: string, node: Nodes): string | undefined {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) {
    return undefined
  }

  const before = text.slice(0, start)
  const after = text.slice(end)
  const label = getLabel(text, node)

  if (label !== undefined) {
    return label.trim()
      ? `${before}${label}${after}`
      : undefined
  }

  return isLoneUrl(node) && /[\w`] \($/.test(before) && after.startsWith(')')
    ? `${before.slice(0, -2)}${after.slice(1)}`
    : undefined
}

function countLinks(text: string): number {
  return getNodes(parseMarkdown(text)).filter(node => node.type === 'link' || node.type === 'image').length
}

/** False when the text takes the reference that follows it: a bracket or a code span left open */
function leavesReference(text: string): boolean {
  return CONTEXTS.every(context => countLinks(`${context}${text}${REFERENCE}`) === countLinks(`${context}${text}`) + 1
    && getNodes(parseMarkdown(`${context}${text}${REFERENCE}`)).some(node => node.type === 'link' && node.url === REFERENCE_URL))
}

function cleanLinks(text: string, source: string): string | undefined {
  let authorUrls: Set<string> | undefined
  let result = text
  const findForeign = (context: string) => {
    const nodes = getNodes(parseMarkdown(`${context}${result}`))
    // Nothing to compare for most texts
    const candidates = nodes.filter(node => isForeign(node, new Set()))
    if (candidates.length > 0) {
      authorUrls ??= getAuthorUrls(source)
    }

    return candidates.find(node => isForeign(node, authorUrls!))
  }

  // Each removal shortens the text: read again until no context has a foreign link
  for (let removed = 0; removed <= MAX_REMOVED_LINKS; removed++) {
    const found = CONTEXTS
      .map(context => ({
        context,
        node: findForeign(context),
      }))
      .find(({ node }) => node !== undefined)
    if (!found) {
      return leavesReference(result)
        ? result
        : undefined
    }

    const cleaned = removeNode(`${found.context}${result}`, found.node!)?.slice(found.context.length)
    if (cleaned === undefined || cleaned.length >= result.length) {
      return undefined
    }
    result = cleaned
  }

  return undefined
}

/**
 * The text without the links its author did not write (`source`): their label
 * stays, and a URL alone between parentheses goes with them. Undefined when
 * the sentence would have a hole, or when a link cannot be left out.
 */
export function removeForeignLinks(text: string, source: string): string | undefined {
  try {
    return cleanLinks(text, source)
  }
  catch {
    // The parser overflows on thousands of nested quotes: nothing can be checked
    return undefined
  }
}
