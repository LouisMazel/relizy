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

/**
 * The credit written in what relizy publishes (the comments, the pull requests
 * of a sync, the notes of the provider releases, the job summaries): the logo
 * and the name, linked to the site, none with `credit: false`. HTML, as the
 * size of a markdown image cannot be set.
 */
export function formatCredit(config: Pick<RelizyConfig, 'credit'>): string | undefined {
  const credit = resolveCredit(config)
  if (!credit) {
    return undefined
  }

  const { name, url, logo } = credit
  const image = logo
    ? `<img src="${escapeHtml(logo)}" alt="" width="12" height="12"> `
    : ''

  return `<a href="${escapeHtml(url)}">${image}${escapeHtml(name)}</a>`
}

function unescapeHtml(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

/** A markdown followed by the line of the credit (`Released with relizy`), as is without credit */
export function addCreditLine(config: Pick<RelizyConfig, 'credit'>, markdown: string, label: string): string {
  const credit = formatCredit(config)

  return credit
    ? `${markdown.trimEnd()}\n\n<sub>${label} ${credit}</sub>`
    : markdown
}

const CREDIT_LINK_REGEX = /<a href="([^"]*)">(?:<img [^>]*width="12" height="12"> )?([^<]*)<\/a>/

/** The line of a markdown ending with the credit, for the terminal: `by relizy (https://relizy.dev)`, any other line as is */
export function formatCreditLineText(line: string): string {
  return line.startsWith('<sub>') && CREDIT_LINK_REGEX.test(line)
    ? line.replace(/<\/?sub>/g, '').replace(CREDIT_LINK_REGEX, (_, url: string, name: string) => unescapeHtml(`${name} (${url})`))
    : line
}
