import type { SocialTemplateVariables, TweetSection, TwitterCredentials, TwitterOptions } from '../types'
import { logger } from '@maz-ui/node'
import { recordLink, showPreview } from './progress'
import { fillSocialTemplate } from './release-overview'
import { extractChangelogSummary } from './social'

export interface ResolvedTwitterCredentials {
  apiKey: string
  apiKeySecret: string
  accessToken: string
  accessTokenSecret: string
}

// eslint-disable-next-line complexity
export function getTwitterCredentials({ socialCredentials, tokenCredentials }: {
  socialCredentials?: TwitterCredentials
  tokenCredentials?: TwitterCredentials
}): ResolvedTwitterCredentials | null {
  const apiKey = socialCredentials?.apiKey
    || tokenCredentials?.apiKey

  const apiKeySecret = socialCredentials?.apiKeySecret
    || tokenCredentials?.apiKeySecret

  const accessToken = socialCredentials?.accessToken
    || tokenCredentials?.accessToken

  const accessTokenSecret = socialCredentials?.accessTokenSecret
    || tokenCredentials?.accessTokenSecret

  if (!apiKey || !apiKeySecret || !accessToken || !accessTokenSecret) {
    logger.error('Twitter is enabled but credentials are missing.')
    logger.log('Set the following environment variables or configure them in social.twitter.credentials or tokens.twitter:')

    if (!apiKey)
      logger.log('  - TWITTER_API_KEY or RELIZY_TWITTER_API_KEY')
    if (!apiKeySecret)
      logger.log('  - TWITTER_API_KEY_SECRET or RELIZY_TWITTER_API_KEY_SECRET')
    if (!accessToken)
      logger.log('  - TWITTER_ACCESS_TOKEN or RELIZY_TWITTER_ACCESS_TOKEN')
    if (!accessTokenSecret)
      logger.log('  - TWITTER_ACCESS_TOKEN_SECRET or RELIZY_TWITTER_ACCESS_TOKEN_SECRET')

    logger.info('Skipping Twitter post')
    return null
  }

  return {
    apiKey,
    apiKeySecret,
    accessToken,
    accessTokenSecret,
  }
}

/**
 * Length of any URL in a post: X shortens them all to t.co links
 */
const TWEET_URL_LENGTH = 23

const URL_REGEX = /https?:\/\/\S+/g
const EMOJI_REGEX = /\p{Extended_Pictographic}/u

/**
 * Code points counting 1 in a post (Latin, Greek, Cyrillic... and the common
 * punctuation), the others count 2 (twitter-text v3 config)
 */
const LIGHT_CODE_POINT_RANGES: [number, number][] = [
  [0x0000, 0x10FF],
  [0x2000, 0x200D],
  [0x2010, 0x201F],
  [0x2032, 0x2037],
]

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

function getCodePointLength(codePoint: number): number {
  return LIGHT_CODE_POINT_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end)
    ? 1
    : 2
}

function getTextLength(text: string): number {
  let length = 0

  for (const { segment } of segmenter.segment(text.normalize('NFC'))) {
    // An emoji counts 2, whatever the code points of its sequence (skin tone, ZWJ...)
    length += EMOJI_REGEX.test(segment)
      ? 2
      : [...segment].reduce((sum, char) => sum + getCodePointLength(char.codePointAt(0)!), 0)
  }

  return length
}

/**
 * Length of a post as X counts it: a URL counts 23 characters, an emoji or a
 * CJK character counts 2.
 */
export function getTweetLength(text: string): number {
  const urls = text.match(URL_REGEX) ?? []

  return getTextLength(text.replace(URL_REGEX, '')) + urls.length * TWEET_URL_LENGTH
}

/**
 * Cut a text so that it fits in `maxLength` (as X counts it) with the ellipsis
 */
function truncateTweetText(text: string, maxLength: number, ellipsis: string): string {
  if (getTweetLength(text) <= maxLength) {
    return text
  }

  const segments = [
    ...segmenter.segment(text),
  ].map(({ segment }) => segment)

  while (segments.length > 0 && getTweetLength(`${segments.join('')}${ellipsis}`) > maxLength) {
    segments.pop()
  }

  return `${segments.join('')}${ellipsis}`
}

// Escape @ mentions to prevent unintended Twitter mentions by inserting a
// zero-width space after @ (e.g., scoped package names like @scope/pkg)
function escapeMentions(text: string): string {
  return text.replace(/@\b/g, '@\u200B')
}

interface TweetSectionState {
  collapsed: boolean
  highlights: number
  packageHighlights: boolean[]
}

function renderTweetSection(section: TweetSection, state: TweetSectionState): string {
  const lines: string[] = section.title
    ? [section.title]
    : []

  if (section.packages) {
    if (state.collapsed) {
      const count = `${section.packages.length} packages`
      return section.title
        ? `${section.title}: ${count}`
        : count
    }

    lines.push(...section.packages.map((pkg, index) => state.packageHighlights[index]
      ? `• ${pkg.label}: ${pkg.highlights[0]}`
      : `• ${pkg.label}`))
  }

  lines.push(...(section.highlights ?? []).slice(0, state.highlights).map(highlight => `• ${highlight}`))

  return lines.join('\n')
}

/** Below, a cut highlight says nothing */
const MIN_HIGHLIGHT_LENGTH = 30

/** What a highlight can take so that each section has one, with its bullet */
function getHighlightLimit(sections: TweetSection[], states: TweetSectionState[], space: number): number {
  const count = sections.filter((section, index) => section.highlights?.length
    || (!states[index]!.collapsed && section.packages?.some(pkg => pkg.highlights.length > 0))).length

  return count > 0
    ? Math.max(MIN_HIGHLIGHT_LENGTH, Math.floor(space / count) - 4)
    : Number.POSITIVE_INFINITY
}

function shortenHighlight(text: string, limit: number): string {
  const cut = truncateTweetText(text, limit - 1, '')
  const space = cut.lastIndexOf(' ')

  // On a word
  return `${(space > 0
    ? cut.slice(0, space)
    : cut).replace(/[,;:]$/, '')}…`
}

/** The highlights that fit, in their order; the first one is cut when none does */
function pickHighlights(highlights: string[], limit: number): string[] {
  const fitting = highlights.filter(text => getTweetLength(text) <= limit)

  return fitting.length > 0 || highlights.length === 0
    ? fitting
    : [
        shortenHighlight(highlights[0]!, limit),
      ]
}

function pickSectionHighlights(section: TweetSection, limit: number): TweetSection {
  return {
    ...section,
    ...(section.highlights && {
      highlights: pickHighlights(section.highlights, limit),
    }),
    ...(section.packages && {
      packages: section.packages.map(pkg => ({
        ...pkg,
        highlights: pickHighlights(pkg.highlights, limit),
      })),
    }),
  }
}

/** The next highlight of a section that fits: the ones that do not are left out */
function addHighlight({ section, state, round, fits }: { section: TweetSection, state: TweetSectionState, round: number, fits: () => boolean }): void {
  while (section.highlights && state.highlights <= round && state.highlights < section.highlights.length) {
    state.highlights++
    if (fits()) {
      break
    }
    state.highlights--
    section.highlights.splice(state.highlights, 1)
  }

  if (!state.collapsed && section.packages?.[round]?.highlights.length) {
    state.packageHighlights[round] = true
    if (!fits()) {
      state.packageHighlights[round] = false
    }
  }
}

/**
 * Render the sections of a tweet within `maxLength` (as X counts it), by
 * priority: the version line of every section (an `independent` group is
 * collapsed to `<title>: N packages` when its packages do not fit, the last
 * groups first), then a highlight per section, then the next ones.
 */
export function fitTweetSections(sections: TweetSection[], maxLength: number): string {
  const states: TweetSectionState[] = sections.map(section => ({
    collapsed: false,
    highlights: 0,
    packageHighlights: (section.packages ?? []).map(() => false),
  }))
  let picked = sections
  const render = () => escapeMentions(picked.map((section, index) => renderTweetSection(section, states[index]!)).join('\n\n'))
  const fits = () => getTweetLength(render()) <= maxLength

  for (let index = sections.length - 1; index >= 0 && !fits(); index--) {
    states[index]!.collapsed = Boolean(sections[index]!.packages)
  }

  const limit = getHighlightLimit(sections, states, maxLength - getTweetLength(render()))
  picked = sections.map(section => pickSectionHighlights(section, limit))

  // A highlight per section, then the next ones: the first sections never take all the space
  const rounds = Math.max(0, ...picked.map(section => Math.max(section.highlights?.length ?? 0, section.packages?.length ?? 0)))
  for (let round = 0; round < rounds; round++) {
    for (const [index, section] of picked.entries()) {
      addHighlight({
        section,
        state: states[index]!,
        round,
        fits,
      })
    }
  }

  return render()
}

export function formatTweetMessage({ template, variables, changelog, postMaxLength }: {
  template: string
  variables: SocialTemplateVariables
  /**
   * Changelog of a single version (markdown, summarized to fit), or the
   * sections of a release of several versions
   */
  changelog: string | TweetSection[]
  postMaxLength: number
}): string {
  const ELLIPSIS = '...'

  // Every placeholder but the changelog, whose length depends on the space they leave
  const templateWithValues = fillSocialTemplate(template, variables)
  const availableForChangelog = Math.max(0, postMaxLength - getTweetLength(templateWithValues.replaceAll('{{changelog}}', '')))

  const finalChangelog = typeof changelog === 'string'
    ? truncateTweetText(escapeMentions(extractChangelogSummary(changelog, { maxLength: postMaxLength, stripBoldMarkers: true })), availableForChangelog, ELLIPSIS)
    : fitTweetSections(changelog, availableForChangelog)

  const message = templateWithValues.replaceAll('{{changelog}}', finalChangelog).trim()

  // Only exceeds the limit when the template and its URLs alone do
  return truncateTweetText(message, postMaxLength, ELLIPSIS)
}

export async function postReleaseToTwitter({
  variables,
  changelog,
  credentials,
  template,
  postMaxLength,
  dryRun = false,
}: TwitterOptions) {
  logger.debug('Preparing Twitter post...')

  const message = formatTweetMessage({
    template,
    variables,
    changelog,
    postMaxLength,
  })

  logger.debug(`Tweet message (${getTweetLength(message)} chars):\n${message}`)

  if (dryRun) {
    showPreview({
      title: 'Twitter post',
      meta: [`Length: ${getTweetLength(message)}/${postMaxLength} chars`],
      content: message,
    })
    return
  }

  try {
    // Dynamically import twitter-api-v2 to avoid issues if it's not installed
    const { TwitterApi } = await import('twitter-api-v2')

    const client = new TwitterApi({
      appKey: credentials.apiKey,
      appSecret: credentials.apiKeySecret,
      accessToken: credentials.accessToken,
      accessSecret: credentials.accessTokenSecret,
    })

    const rwClient = client.readWrite

    logger.debug(`Posting tweet: ${message}`)

    const tweet = await rwClient.v2.tweet(message)

    logger.info(`Tweet posted successfully! Tweet ID: ${tweet.data.id}`)
    logger.info(`Tweet URL: https://twitter.com/i/web/status/${tweet.data.id}`)
    recordLink({ step: 'social', label: 'Tweet', url: `https://x.com/i/web/status/${tweet.data.id}` })

    return tweet
  }
  catch (error: any) {
    // Check if it's a missing dependency error
    if (error.code === 'ERR_MODULE_NOT_FOUND' || error.message?.includes('twitter-api-v2')) {
      logger.error('Twitter API dependency not found. Please install it with: pnpm add twitter-api-v2')
      throw new Error('Missing dependency: twitter-api-v2. Install it with: pnpm add twitter-api-v2', { cause: error })
    }

    const httpCode = error?.code
    const apiData = error?.data
    const apiErrors = error?.errors
    const rateLimit = error?.rateLimit

    logger.error('Failed to post tweet:', error.message || error)
    if (httpCode) {
      logger.error(`HTTP code: ${httpCode}`)
    }
    if (apiData) {
      logger.error('Twitter response body:', JSON.stringify(apiData, null, 2))
    }
    if (apiErrors) {
      logger.error('Twitter errors:', JSON.stringify(apiErrors, null, 2))
    }
    if (rateLimit) {
      logger.error('Rate limit info:', JSON.stringify(rateLimit, null, 2))
    }

    if (httpCode === 402) {
      logger.warn(
        'Twitter/X returned 402 (Payment Required - likely `CreditsDepleted`).\n'
        + 'Since February 2026, the X API runs on a pay-per-use model - there is no free tier anymore.\n'
        + 'Each POST /2/tweets costs $0.010, debited from credits you top up in advance.\n'
        + 'Top up your balance at https://developer.x.com → Billing, then retry.\n'
        + 'Reference: https://docs.x.com/x-api/getting-started/pricing',
      )
    }

    throw error
  }
}
