import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import type { ResolvedReleaseNotes } from './options'
import { formatChangelogEntry, stripNameStatus } from '@relizy/core'
import { removeCredits, removeReferences, removeTitleReferences } from './clean'
import { fillNoteTemplate } from './options'

/** What a note tells, by section */
export interface NoteEntries {
  breaking: GitCommit[]
  sections: { type: string, title: string, lines: GitCommit[] }[]
  dependencies: GitCommit[]
}

const BREAKING_TITLE = '⚠️ Breaking Changes'
const DEPENDENCIES_TITLE = '📦 Dependencies'

/** The title of a note: its version and its date, or its date alone */
export function getNoteTitle({ template, name, version, date }: { template: string, name: string, version?: string, date: string }): string {
  return version
    ? fillNoteTemplate(template, { name, version, date })
    : date
}

function toYaml(value: string): string {
  return /^[a-z][\w-]*$/i.test(value)
    ? value
    : JSON.stringify(value)
}

export function renderHeader({ title, frontmatter, name, version, date }: { title: string, frontmatter: boolean, name: string, version?: string, date: string }): string {
  return frontmatter
    ? [
        '---',
        ...(version
          ? [`version: ${version}`]
          : []),
        `date: ${date}`,
        `name: ${toYaml(name)}`,
        '---',
      ].join('\n')
    : `# ${title}`
}

/** The text of a note file without its title nor its frontmatter */
export function removeHeader(content: string): string {
  return content
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .trimStart()
    .replace(/^# .*(?:\r?\n|$)/, '')
    .trim()
}

function renderEntry(commit: GitCommit, { config, options, hasDetails }: { config: ResolvedRelizyConfig, options: ResolvedReleaseNotes, hasDetails: boolean }): string {
  const clean = (text: string, remove = removeReferences) => options.references
    ? text
    : remove(text, config.repo)

  return formatChangelogEntry({
    commit: {
      ...commit,
      description: clean(commit.description, removeTitleReferences) || commit.description,
      body: hasDetails
        ? clean(removeCredits(stripNameStatus(commit.body)))
        : '',
    },
    repo: config.repo,
    includeCommitBody: true,
    scope: options.scopes,
    references: options.references,
    breakingMark: false,
  })
}

/** A blank line around the entries with details, none between the others */
function joinEntries(entries: string[]): string {
  return entries.reduce((text, entry, index) => {
    const separator = entry.includes('\n') || entries[index - 1]!.includes('\n')
      ? '\n\n'
      : '\n'
    return `${text}${separator}${entry}`
  })
}

/** The sections of a note: the breaking changes, the types in their order, the dependencies */
export function renderEntries({ entries, config, options }: { entries: NoteEntries, config: ResolvedRelizyConfig, options: ResolvedReleaseNotes }): string {
  const sections = [
    { title: BREAKING_TITLE, lines: entries.breaking, hasDetails: true },
    ...entries.sections.map(({ type, title, lines }) => ({ title, lines, hasDetails: options.details.includes(type) })),
    { title: DEPENDENCIES_TITLE, lines: entries.dependencies, hasDetails: false },
  ].filter(({ lines }) => lines.length > 0)

  return sections.length > 0
    ? sections.map(({ title, lines, hasDetails }) => `## ${title}\n\n${joinEntries(lines.map(line => renderEntry(line, { config, options, hasDetails })))}`).join('\n\n')
    : config.templates.emptyChangelogContent
}
