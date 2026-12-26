import type { ReleaseNote, ReleaseNotesConfig } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import { isAbsolute, normalize } from 'node:path'
import { readPackageJson } from '../repo'

/**
 * The options of the release notes with their defaults, and the checks of
 * their form: the packages are only read when the notes are written
 */

export interface ResolvedReleaseNote extends ReleaseNote {
  output: string
  title: string
}

export interface ResolvedReleaseNotes extends Required<Omit<ReleaseNotesConfig, 'notes' | 'output' | 'title' | 'types'>> {
  notes: ResolvedReleaseNote[]
  /** The types kept in their order, with the title given by the config */
  types: { type: string, title?: string }[]
}

const VERSION = '{{version}}'
const DEFAULT_TYPES = ['feat', 'fix', 'perf']

/** Replace `{{name}}` by its value; a placeholder without value is kept */
export function fillNoteTemplate(template: string, values: Record<string, string | undefined>): string {
  return Object.entries(values).reduce((text, [key, value]) => value === undefined
    ? text
    : text.replaceAll(`{{${key}}}`, value), template)
}

function getUserOptions({ releaseNotes }: Pick<ResolvedRelizyConfig, 'releaseNotes'>): ReleaseNotesConfig | undefined {
  return releaseNotes === true
    ? {}
    : releaseNotes || undefined
}

/** The release notes of the config, undefined when they are off */
export function getReleaseNotes(config: ResolvedRelizyConfig): ResolvedReleaseNotes | undefined {
  const options = getUserOptions(config)
  if (!options) {
    return undefined
  }

  const notes = options.notes ?? [
    { name: config.projectName || readPackageJson(config.cwd)?.name || 'project', packages: ['*'] },
  ]
  const types = options.types ?? DEFAULT_TYPES
  const output = options.output ?? (notes.length > 1
    ? `release-notes/{{name}}/${VERSION}.md`
    : `release-notes/${VERSION}.md`)

  return {
    notes: notes.map(note => ({
      ...note,
      output: fillNoteTemplate(note.output ?? output, { name: note.name }),
      title: note.title ?? options.title ?? `${VERSION} - {{date}}`,
    })),
    types: Array.isArray(types)
      ? types.map(type => ({ type }))
      : Object.entries(types).map(([type, title]) => ({ type, title })),
    frontmatter: options.frontmatter ?? false,
    details: options.details ?? ['feat'],
    scopes: options.scopes ?? false,
    references: options.references ?? false,
    dependencies: options.dependencies ?? false,
    prereleases: options.prereleases ?? true,
    forbidden: options.forbidden ?? [],
  }
}

function assertNote(note: ReleaseNote | undefined, names: Set<string>): asserts note is ReleaseNote {
  if (!note?.name || typeof note.name !== 'string') {
    throw new Error('Each note of releaseNotes.notes needs a name')
  }
  if (names.has(note.name)) {
    throw new Error(`Release note "${note.name}" is defined twice in releaseNotes.notes`)
  }
  if (!Array.isArray(note.packages) || note.packages.length === 0) {
    throw new Error(`Release note "${note.name}" needs at least one name or glob in packages`)
  }
}

function assertOutput({ name, output }: ResolvedReleaseNote, outputs: Map<string, string>): void {
  if (!output.includes(VERSION)) {
    throw new Error(`The output of the release note "${name}" needs ${VERSION}: "${output}" would be kept as a note written by hand from the second release`)
  }

  const path = normalize(output)
  if (isAbsolute(path) || path.startsWith('..')) {
    throw new Error(`The output of the release note "${name}" must be in the project: "${output}"`)
  }

  const other = outputs.get(path)
  if (other !== undefined) {
    throw new Error(`The release notes "${other}" and "${name}" have the same output "${output}": add {{name}} to it`)
  }
  outputs.set(path, name)
}

/** Fail on a mistake in the form of `releaseNotes`, when the config is loaded */
export function validateReleaseNotes(config: ResolvedRelizyConfig): void {
  const options = getUserOptions(config)
  if (!options) {
    return
  }

  if (options.notes !== undefined) {
    if (!Array.isArray(options.notes) || options.notes.length === 0) {
      throw new Error('releaseNotes.notes must be a non-empty array of notes')
    }
    const names = new Set<string>()
    for (const note of options.notes) {
      assertNote(note, names)
      names.add(note.name)
    }
  }

  const { notes, types, details, forbidden } = getReleaseNotes(config)!
  const outputs = new Map<string, string>()
  for (const note of notes) {
    assertOutput(note, outputs)
  }

  for (const [option, type] of [
    ...types.map(({ type }) => ['types', type]),
    ...details.map(type => ['details', type]),
  ]) {
    if (config.types[type!] === undefined) {
      throw new Error(`releaseNotes.${option}: unknown commit type "${type}" (the ones of types: ${Object.keys(config.types).join(', ')})`)
    }
  }

  if (forbidden.some(term => typeof term === 'string' ? !term.trim() : !(term instanceof RegExp))) {
    throw new Error('releaseNotes.forbidden only takes non-empty strings and regular expressions')
  }
}
