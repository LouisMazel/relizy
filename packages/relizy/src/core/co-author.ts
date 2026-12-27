import type { ResolvedRelizyConfig } from './config'
import { RELIZY_BOT_IDENTITY, tryGitSync } from '@relizy/core'

/**
 * The co-author of the commits relizy writes (`coAuthor` of the config): the
 * release commit, the merge commit of a branch sync, and the merge made when
 * the push of a release is rejected.
 */

const TRAILER_LINE_REGEX = /^(?:[a-z0-9-]+: \S|\s+\S)/i

/** The trailer of the co-author, none when there is no co-author or when it is the author of the commits */
export function getCoAuthorTrailer({ coAuthor, cwd }: Pick<ResolvedRelizyConfig, 'coAuthor' | 'cwd'>): string | undefined {
  if (!coAuthor) {
    return undefined
  }

  const { name, email } = coAuthor === true
    ? RELIZY_BOT_IDENTITY
    : coAuthor
  // The author of the next commit, from the environment or the git config: `name <email> date`
  const author = tryGitSync(['var', 'GIT_AUTHOR_IDENT'], { cwd })

  return author?.startsWith(`${name} <`)
    ? undefined
    : `Co-authored-by: ${name} <${email}>`
}

/**
 * The body of a commit, ending with the trailer of the co-author: in the
 * paragraph of the trailers when the body ends with one, as git only reads the
 * last paragraph.
 */
export function addCoAuthorToBody(config: Pick<ResolvedRelizyConfig, 'coAuthor' | 'cwd'>, body?: string): string | undefined {
  const trailer = getCoAuthorTrailer(config)
  if (!trailer || body?.toLowerCase().includes(trailer.toLowerCase())) {
    return body
  }

  const text = body?.trim()
  if (!text) {
    return trailer
  }

  const lastParagraph = text.split(/\n\s*\n/).at(-1)!.split('\n')
  const separator = !/^\s/.test(lastParagraph[0]!) && lastParagraph.every(line => TRAILER_LINE_REGEX.test(line))
    ? '\n'
    : '\n\n'

  return `${text}${separator}${trailer}`
}

/** The message of a commit, with the trailer of the co-author at the end of its body */
export function addCoAuthorToMessage(config: Pick<ResolvedRelizyConfig, 'coAuthor' | 'cwd'>, message: string): string {
  const [title, ...lines] = message.trim().split('\n')
  const body = lines.join('\n').trim()
  const bodyWithCoAuthor = addCoAuthorToBody(config, body)

  return bodyWithCoAuthor === body
    ? message
    : `${title}\n\n${bodyWithCoAuthor}`
}
