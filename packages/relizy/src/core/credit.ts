import type { Credit, RelizyConfig } from '../types'

/** The credit of relizy, with `credit: true` */
export const RELIZY_CREDIT: Credit = { name: 'relizy', url: 'https://relizy.dev', logo: 'https://relizy.dev/logo.svg' }

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/** Who is credited, none with `credit: false` */
export function resolveCredit({ credit }: Pick<RelizyConfig, 'credit'>): Credit | undefined {
  return credit === true
    ? RELIZY_CREDIT
    : credit || undefined
}

/** How the notes of a release and its posts introduce the credit: `Released with relizy` */
export const RELEASE_CREDIT_LABEL = 'Released with'

type CreditConfig = Pick<RelizyConfig, 'credit' | 'repo'>

/** The size of the logo, in pixels: the one of the text around it */
const LOGO_SIZES = { small: 12, large: 20 }

/**
 * The credit written in what relizy publishes (the comments, the pull requests
 * of a sync, the notes of the provider releases, the job summaries): the logo
 * and the name, linked to the site, none with `credit: false`. HTML, as the
 * size of a markdown image cannot be set.
 */
function formatCreditLink({ name, url, logo }: Credit, size: keyof typeof LOGO_SIZES): string {
  const pixels = LOGO_SIZES[size]
  const alignment = size === 'large'
    ? ' align="absmiddle"'
    : ''
  const image = logo
    ? `<img src="${escapeHtml(logo)}" alt="" width="${pixels}" height="${pixels}"${alignment}> `
    : ''
  const label = size === 'large'
    ? `<b>${escapeHtml(name)}</b>`
    : escapeHtml(name)

  return `<a href="${escapeHtml(url)}">${image}${label}</a>`
}

export function formatCredit(config: CreditConfig): string | undefined {
  const credit = resolveCredit(config)

  return credit && formatCreditLink(credit, 'small')
}

/** The forges that load the images of a comment for its readers */
const PROXIED_DOMAINS = new Set(['github.com', 'gitlab.com'])

/**
 * The credit of a comment. On another forge, the browser of each reader would
 * load the logo of relizy from its site: the name alone. The logo of `credit`
 * is the choice of the project, it stays.
 */
export function formatCommentCredit(config: CreditConfig): string | undefined {
  const credit = resolveCredit(config)
  const isProxied = !config.repo?.domain || PROXIED_DOMAINS.has(config.repo.domain)

  return credit && formatCreditLink(isProxied || credit !== RELIZY_CREDIT
    ? credit
    : { ...credit, logo: undefined }, 'small')
}

function unescapeHtml(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

/** A markdown followed by a small line with the credit (`Opened by relizy`), as is without credit */
export function addCreditLine(config: CreditConfig, markdown: string, label: string): string {
  const credit = formatCredit(config)

  return credit
    ? `${markdown.trimEnd()}\n\n<sub>${label} ${credit}</sub>`
    : markdown
}

/** The notes of a release followed by the credit, as is without credit */
export function addReleaseCredit(config: CreditConfig, notes: string): string {
  const credit = resolveCredit(config)

  return credit
    ? `${notes.trimEnd()}\n\n---\n\n${RELEASE_CREDIT_LABEL} ${formatCreditLink(credit, 'large')}`
    : notes
}

const CREDIT_LINK_REGEX = /<a href="([^"]*)">(?:<img [^>]*width="(?:12|20)"[^>]*> )?(?:<b>)?([^<]*)(?:<\/b>)?<\/a>/

/** The line of a markdown ending with the credit, for the terminal: `by relizy (https://relizy.dev)`, any other line as is */
export function formatCreditLineText(line: string): string {
  const isCredit = line.startsWith('<sub>') || line.startsWith(`${RELEASE_CREDIT_LABEL} <a href=`)

  return isCredit && CREDIT_LINK_REGEX.test(line)
    ? line.replace(/<\/?sub>/g, '').replace(CREDIT_LINK_REGEX, (_, url: string, name: string) => unescapeHtml(`${name} (${url})`))
    : line
}
