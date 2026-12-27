import type { ResolvedRelizyConfig } from './config'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The entry of a version in a `CHANGELOG.md` already written
 */

const FENCE_REGEX = /^\s*(?:```|~~~)/
const CONTRIBUTORS_TITLE = '### ❤️ Contributors'
/** The entry of the root changelog that gathers the ones of independent packages */
const AGGREGATE_REGEX = /^\*\*Multiple Packages Updated\*\* - /

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

/**
 * The title of the entry of a release, whatever the previous version and the
 * day it was written. Undefined when the template does not tell the version.
 */
function getTitleRegex(template: string | undefined, tag: string): RegExp | undefined {
  const title = template || '{{oldVersion}}...{{newVersion}}'
  if (!title.includes('{{newVersion}}')) {
    return undefined
  }

  const pattern = escapeRegExp(title)
    .replaceAll(escapeRegExp('{{oldVersion}}'), String.raw`\S+`)
    .replaceAll(escapeRegExp('{{newVersion}}'), escapeRegExp(tag))
    .replaceAll(escapeRegExp('{{date}}'), String.raw`\d{4}-\d{2}-\d{2}`)

  return new RegExp(`^## ${pattern}\\s*$`)
}

/** The index of the first line matching outside the code blocks, from `start` */
function findLine(lines: string[], start: number, matches: (line: string) => boolean): number {
  let inCode = false

  for (let index = start; index < lines.length; index++) {
    if (FENCE_REGEX.test(lines[index]!)) {
      inCode = !inCode
    }
    else if (!inCode && matches(lines[index]!)) {
      return index
    }
  }

  return -1
}

/**
 * The changes of a release in the `CHANGELOG.md` of a directory: its entry
 * without the title, the compare link and the contributors. Undefined when the
 * file or the entry is missing.
 */
export function readChangelogSection({ directory, tag, config }: { directory: string, tag: string, config: ResolvedRelizyConfig }): string | undefined {
  const path = join(directory, 'CHANGELOG.md')
  const titleRegex = getTitleRegex(config.templates?.changelogTitle, tag)
  if (!titleRegex || !existsSync(path)) {
    return undefined
  }

  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  const start = findLine(lines, 0, line => titleRegex.test(line))
  if (start === -1) {
    return undefined
  }

  const end = findLine(lines, start + 1, line => line.startsWith('## ') || AGGREGATE_REGEX.test(line) || line.trim() === CONTRIBUTORS_TITLE)
  const body = lines
    .slice(start + 1, end === -1
      ? undefined
      : end)
    .join('\n')
    .trim()
    .replace(/^\[compare changes\]\([^)]*\)/, '')
    .trim()

  return body || undefined
}
