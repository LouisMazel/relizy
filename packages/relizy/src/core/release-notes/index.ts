import type { GitCommit } from '@relizy/core'
import type { BumpResultTruthy } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { ReleaseNotesStepData } from '../events'
import type { ResolvedReleaseNote, ResolvedReleaseNotes } from './options'
import type { NoteRelease } from './releases'
import type { NoteEntries } from './render'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { logger } from '@maz-ui/node'
import { extractVersionFromTag, tryGitSync } from '@relizy/core'
import { isAIRewritingVersion } from '../ai'
import { applyText } from '../ai/entries'
import { generateAIReleaseNote } from '../ai/release-notes'
import { executeFormatCmd } from '../changelog-format'
import { showPreview } from '../progress'
import { recordReleaseFile } from '../release-files'
import { getLastReleaseCommit } from '../released'
import { getNoteEntries } from './entries'
import { findForbiddenTerms } from './forbidden'
import { fillNoteTemplate, getReleaseNotes } from './options'
import { getProjectPackages } from './packages'
import { getNoteRelease, getPackageReleases } from './releases'
import { getNoteTitle, renderEntries, renderHeader } from './render'

export { getReleaseNotes, validateReleaseNotes } from './options'
export { assertReleaseNotePackages } from './packages'

type WrittenNote = ReleaseNotesStepData['notes'][number]

/**
 * The dated note already written for a release, the last one: added since the
 * last release for the one to come, by its commit for a release already made
 * (or after it, for the last one). The others are the ones of other releases.
 */
function findDatedFile(files: string[], release: NoteRelease, config: ResolvedRelizyConfig): string | undefined {
  const isIn = (commit: string | undefined, file: string) => commit !== undefined
    && tryGitSync(['cat-file', '-e', `${commit}:./${file}`], { cwd: config.cwd }) !== undefined
  const last = getLastReleaseCommit(config)
  const commit = release.isPast
    ? getLastReleaseCommit(config, release.to)
    : last
  const previous = release.isPast && commit
    ? getLastReleaseCommit(config, `${commit}^`)
    : commit

  return (release.isPast ? files.findLast(file => isIn(commit, file) && !isIn(previous, file)) : undefined)
    ?? (commit === last ? files.findLast(file => !isIn(commit, file)) : undefined)
}

/** The file of a note. A dated note never replaces the one of another release of the day (`2026-12-26-2.md`). */
function getNoteFile({ note, release, config, isNewRelease }: { note: ResolvedReleaseNote, release: NoteRelease, config: ResolvedRelizyConfig, isNewRelease: boolean }): string {
  if (release.version) {
    return fillNoteTemplate(note.output, { version: release.version })
  }

  const getDated = (count: number) => fillNoteTemplate(note.output, {
    version: count === 1
      ? release.date
      : `${release.date}-${count}`,
  })
  const files: string[] = []
  while (existsSync(join(config.cwd, getDated(files.length + 1)))) {
    files.push(getDated(files.length + 1))
  }

  // Without a commit and its tag, nothing tells which release a note already there is the one of
  const isUntraced = isNewRelease && !(config.release.commit && config.release.gitTag)

  return (isUntraced ? undefined : findDatedFile(files, release, config)) ?? getDated(files.length + 1)
}

/** The changes with the texts of the AI, the ones it left out taken out; the others keep the text of their author */
function applyTexts({ entries, texts, config, options }: { entries: NoteEntries, texts?: Awaited<ReturnType<typeof generateAIReleaseNote>>['texts'], config: ResolvedRelizyConfig, options: ResolvedReleaseNotes }): NoteEntries {
  const apply = (lines: GitCommit[], hasDetails: boolean) => lines.flatMap((line) => {
    const text = texts?.get(line)
    if (text?.omitted) {
      return []
    }
    const hasBody = line.isBreaking || (hasDetails && Boolean(config.changelog.includeCommitBody))
    const body = hasBody
      ? line.body
      : ''

    if (!text) {
      return { ...line, body }
    }

    // How to migrate is never lost, even when the AI only wrote a summary
    return line.isBreaking && text.points.length === 0
      ? { ...line, description: text.summary, body }
      : applyText(line, text, body)
  })

  return {
    breaking: apply(entries.breaking, true),
    sections: entries.sections.map(section => ({ ...section, lines: apply(section.lines, options.details.includes(section.type)) })),
    dependencies: entries.dependencies,
  }
}

/** The markdown of a note */
async function generateNote({ note, release, config, options, dryRun, checkAI }: {
  note: ResolvedReleaseNote
  release: NoteRelease
  config: ResolvedRelizyConfig
  options: ResolvedReleaseNotes
  dryRun: boolean
  checkAI: () => Promise<void>
}): Promise<{ content: string, isSimulated: boolean }> {
  const entries = await getNoteEntries({ config, options, release, dryRun })
  const lines = [
    ...entries.breaking,
    ...entries.sections.flatMap(section => section.lines),
  ]
  const usesAI = lines.length > 0
    && Boolean(config.ai?.releaseNotes?.enabled)
    && (!release.isPrerelease || isAIRewritingVersion(config, 'releaseNotes', release.version ?? '0.0.0-0'))
  const summaryOnly = new Set(entries.sections.filter(({ type }) => !options.details.includes(type)).flatMap(({ lines }) => lines))
  if (usesAI) {
    await checkAI()
  }
  const { texts, isSimulated } = usesAI
    ? await generateAIReleaseNote({
        config: {
          ...config,
          changelog: { ...config.changelog, groupByPr: true, includeCommitBody: true },
        },
        lines,
        paths: release.sources.map(({ pkg }) => pkg.path),
        context: {
          project: note.name,
          version: release.version,
          previousVersion: extractVersionFromTag(release.sources[0]?.from ?? '', note.version) || undefined,
        },
        noteName: note.name,
        forbidden: options.forbidden,
        isSummaryOnly: line => summaryOnly.has(line),
        dryRun,
      })
    : { texts: undefined, isSimulated: false }

  const { version, date } = release
  const header = renderHeader({
    title: getNoteTitle({ template: note.title, name: note.name, version, date }),
    frontmatter: options.frontmatter,
    name: note.name,
    version,
    date,
  })
  const body = renderEntries({
    entries: applyTexts({ entries, texts, config, options }),
    config,
    options,
  })

  return { content: `${header}\n\n${body}\n`, isSimulated }
}

/** The forbidden terms of the notes, as the errors list them */
export function describeForbiddenTerms(notes: WrittenNote[], options: ResolvedReleaseNotes): { name: string, message: string }[] {
  return notes.flatMap(({ name, file, content }) => findForbiddenTerms(content, options.forbidden).map(({ text, term, line }) => ({
    name,
    message: `- ${name}, ${file}:${line}: "${text}" (${term})`,
  })))
}

/** Fail when a note has a forbidden term; only a warning when the AI, simulated, can still write it another way */
function checkForbiddenTerms({ notes, options, simulated }: { notes: WrittenNote[], options: ResolvedReleaseNotes, simulated: Set<string> }): void {
  const messages = describeForbiddenTerms(notes, options)
  const refused = messages.filter(({ name }) => !simulated.has(name))
  const warned = messages.filter(({ name }) => simulated.has(name))

  if (warned.length > 0) {
    logger.warn(`Forbidden terms in the release notes, before the AI writes them (simulated in dry run):\n${warned.map(({ message }) => message).join('\n')}`)
  }
  if (refused.length > 0) {
    throw new Error([
      'Forbidden terms in the release notes (releaseNotes.forbidden):',
      ...refused.map(({ message }) => message),
      'Fix the line when the file is written by hand. Else write the file by hand, it is kept as it is, or run again when the text is the one of the AI. The title of a pull request already merged is in its merge commit: renaming it changes nothing.',
    ].join('\n'))
  }
}

/** Put back the files as they were before the notes, so a refused note is not taken for one written by hand */
function restoreFiles(cwd: string, originals: Map<string, string | null>): void {
  for (const [file, content] of originals) {
    if (content === null) {
      rmSync(join(cwd, file), { force: true })
    }
    else {
      writeFileSync(join(cwd, file), content)
    }
  }
}

interface NotesRun {
  config: ResolvedRelizyConfig
  options: ResolvedReleaseNotes
  overwrite: boolean
  dryRun: boolean
  hasPreview: boolean
  /** The notes of a bump, not the ones written again by the command alone */
  isNewRelease: boolean
  /** Before the first call to the AI, never without one */
  checkAI: () => Promise<void>
  /** The files written by the run, with their content before it */
  originals: Map<string, string | null>
}

/** Write a note, or keep the file already there */
async function writeNote({ note, release, run: { config, options, overwrite, dryRun, isNewRelease, checkAI, originals } }: { note: ResolvedReleaseNote, release: NoteRelease, run: NotesRun }): Promise<{ written: WrittenNote, isSimulated: boolean }> {
  const file = getNoteFile({ note, release, config, isNewRelease })
  const path = join(config.cwd, file)
  const existing = existsSync(path)
    ? readFileSync(path, 'utf8')
    : null
  const written = { name: note.name, version: release.version, file }

  if (existing !== null && !overwrite) {
    logger.info(`Release note ${note.name}: ${file} is already written, it is kept`)
    // In the release commit, even when it is not committed yet
    if (!dryRun) {
      recordReleaseFile(path)
    }
    return { written: { ...written, content: existing, kept: true }, isSimulated: false }
  }

  const { content, isSimulated } = await generateNote({ note, release, config, options, dryRun, checkAI })
  if (!dryRun) {
    // First: when it fails, nothing has to be put back
    mkdirSync(dirname(path), { recursive: true })
    originals.set(file, existing)
    recordReleaseFile(path)
    writeFileSync(path, content)
  }
  return { written: { ...written, content }, isSimulated }
}

/** Format the notes written, or preview them: the notes as they are in their files */
async function finishNotes(notes: WrittenNote[], { config, dryRun, hasPreview, originals }: NotesRun): Promise<WrittenNote[]> {
  if (dryRun) {
    for (const { name, file, content } of hasPreview ? notes : []) {
      showPreview({ title: `Release note ${name}`, meta: [file], content })
    }
    return notes
  }

  if (originals.size > 0) {
    await executeFormatCmd({
      config,
      dryRun,
      files: [...originals.keys()].map(file => join(config.cwd, file)),
      subject: 'release notes',
    })
  }
  return notes.map(note => ({ ...note, content: readFileSync(join(config.cwd, note.file), 'utf8') }))
}

/** Why a note is not written, undefined when it is */
function getSkipReason(note: ResolvedReleaseNote, release: NoteRelease | undefined, options: ResolvedReleaseNotes): string | undefined {
  if (!release) {
    return note.version
      ? `${note.version} is not in the last release (--from and --to tell an older one)`
      : 'none of its packages is in the last release (--from and --to tell an older one)'
  }

  return release.isPrerelease && !options.prereleases
    ? 'a prerelease has none (releaseNotes.prereleases: false)'
    : undefined
}

/**
 * Write the release notes of a release: the ones of the bump, else the ones of
 * the current versions (or of `config.to`). A file of a version already there is
 * kept, never written by the AI nor formatted. On an error, the files are put back.
 */
export async function writeReleaseNotes({ config, bumpResult, only, groups, overwrite = false, dryRun, hasPreview = true, checkAI }: {
  config: ResolvedRelizyConfig
  bumpResult?: BumpResultTruthy
  /** The names of the notes to write, all of them by default */
  only?: string[]
  /** Only the packages of these version groups count as released */
  groups?: string[]
  overwrite?: boolean
  dryRun: boolean
  /** Show the notes of a dry run */
  hasPreview?: boolean
  /** The check of the AI provider, run once and only when the AI writes a note */
  checkAI?: () => Promise<void>
}): Promise<WrittenNote[]> {
  const options = getReleaseNotes(config)
  if (!options) {
    return []
  }

  const packages = getProjectPackages(config)
  const releases = await getPackageReleases({ config, packages, bumpResult, groups })
  let checked: Promise<void> | undefined
  const run: NotesRun = { config, options, overwrite, dryRun, hasPreview, isNewRelease: Boolean(bumpResult), checkAI: () => checked ??= checkAI?.() ?? Promise.resolve(), originals: new Map() }
  const notes: WrittenNote[] = []
  const simulated = new Set<string>()

  try {
    for (const note of options.notes.filter(({ name }) => !only?.length || only.includes(name))) {
      const release = await getNoteRelease({ note, config, packages, releases })
      const reason = getSkipReason(note, release, options)
      if (!release || reason) {
        logger.info(`No release note ${note.name}: ${reason}`)
        continue
      }

      const { written, isSimulated } = await writeNote({ note, release, run })
      notes.push(written)
      if (isSimulated) {
        simulated.add(note.name)
      }
    }

    const final = await finishNotes(notes, run)
    checkForbiddenTerms({ notes: final, options, simulated })

    return final
  }
  catch (error) {
    restoreFiles(config.cwd, run.originals)
    throw error
  }
}
