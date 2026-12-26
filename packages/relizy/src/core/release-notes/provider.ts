import type { BumpResultTruthy } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { ReleaseNotesStepData } from '../events'
import type { ResolvedReleaseNote } from './options'
import type { NotePackage, ProviderReleaseTarget } from './packages'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getRunState } from '../events'
import { readPackageJson } from '../repo'
import { fillNoteTemplate, getReleaseNotes } from './options'
import { getNotePackages, getProjectPackages, getProviderReleaseTarget, getTargetKey, isIndependent } from './packages'
import { removeHeader } from './render'

/**
 * The notes that replace the changelog in the releases of GitHub and GitLab
 * (`providerRelease` of a note)
 */

type RecordedNotes = ReleaseNotesStepData['notes']

const RECORDED = Symbol('release notes')
const PROVIDER_NOTES = Symbol('provider release notes')

/** The notes the run wrote, the only place where the ones of a dry run are */
export function getRecordedNotes(): RecordedNotes {
  return getRunState<RecordedNotes>(RECORDED, () => [])
}

export function setRecordedNotes(notes: RecordedNotes): void {
  const recorded = getRecordedNotes()
  recorded.splice(0, recorded.length, ...notes)
}

/** The text of the releases, by release (`getTargetKey`) */
function getProviderNotes(): Map<string, string> {
  return getRunState(PROVIDER_NOTES, () => new Map<string, string>())
}

function getProviderTargets(config: ResolvedRelizyConfig): { note: ResolvedReleaseNote, target: ProviderReleaseTarget, packages: NotePackage[] }[] {
  const notes = getReleaseNotes(config)?.notes.filter(note => note.providerRelease) ?? []
  if (notes.length === 0) {
    return []
  }

  const packages = getProjectPackages(config)
  return notes.flatMap((note) => {
    const target = getProviderReleaseTarget(note, packages)
    return target
      ? [
          { note, target, packages },
        ]
      : []
  })
}

function getTargetVersion({ target, packages, config, bumpResult }: { target: ProviderReleaseTarget, packages: NotePackage[], config: ResolvedRelizyConfig, bumpResult?: BumpResultTruthy }): string | undefined {
  if (target.isRoot) {
    return bumpResult
      ? bumpResult.newVersion
      : readPackageJson(config.cwd)?.version
  }

  return bumpResult
    ? bumpResult.bumpedPackages.find(({ name }) => name === target.packageName)?.newVersion
    : packages.find(({ pkg }) => pkg.name === target.packageName)?.pkg.version
}

/** Read the notes of the releases to create: the ones of the run, else their files */
export function loadProviderNotes({ config, bumpResult }: { config: ResolvedRelizyConfig, bumpResult?: BumpResultTruthy }): void {
  const provided = getProviderNotes()
  provided.clear()

  for (const { note, target, packages } of getProviderTargets(config)) {
    const version = getTargetVersion({ target, packages, config, bumpResult })
    if (!version) {
      continue
    }

    const path = join(config.cwd, fillNoteTemplate(note.output, { version }))
    const content = existsSync(path)
      ? readFileSync(path, 'utf8')
      : getRecordedNotes().find(recorded => recorded.name === note.name && recorded.version === version)?.content
    const body = content && removeHeader(content)
    if (body) {
      provided.set(getTargetKey(target), body)
    }
  }
}

/** The note that is the text of a release, undefined to use the changelog */
export function getProviderNote(target: ProviderReleaseTarget): string | undefined {
  return getProviderNotes().get(getTargetKey(target))
}

/** The releases sure to have a note once the release has written them, before it runs */
function getExpectedTargets(config: ResolvedRelizyConfig): Set<string> {
  const options = getReleaseNotes(config)
  if (!options?.prereleases || !config.release.releaseNotes) {
    return new Set()
  }

  return new Set(getProviderTargets(config)
    // A `selective` root version can be released without the package of the note
    .filter(({ note, target, packages }) => {
      if (!target.isRoot) {
        return true
      }
      const root = packages.filter(entry => !isIndependent(entry))
      const own = getNotePackages(note, packages)
      const main = own.find(({ pkg }) => pkg.name === note.version) ?? own[0]
      return main?.config.monorepo?.versionMode !== 'selective'
        || (!note.version && root.every(({ pkg }) => own.some(entry => entry.pkg.name === pkg.name)))
    })
    .map(({ target }) => getTargetKey(target)))
}

/**
 * True when every release of a config (the one of a version group with groups)
 * takes its text from a note: the AI of the provider releases is not needed.
 * `isWritten` once the notes are written.
 */
export function isCoveredByNotes({ config, targetConfig, isWritten }: { config: ResolvedRelizyConfig, targetConfig: ResolvedRelizyConfig, isWritten: boolean }): boolean {
  const covered = isWritten
    ? new Set(getProviderNotes().keys())
    : getExpectedTargets(config)
  if (covered.size === 0) {
    return false
  }
  if (!isIndependent({ config: targetConfig })) {
    return covered.has('root')
  }

  // The packages of this config only
  const packages = getProjectPackages({
    ...targetConfig,
    monorepo: { ...targetConfig.monorepo, groups: undefined } as ResolvedRelizyConfig['monorepo'],
  })
  return packages.length > 0 && packages.every(({ pkg }) => covered.has(getTargetKey({ isRoot: false, packageName: pkg.name })))
}
