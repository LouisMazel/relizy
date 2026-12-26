import type { ReadPackage } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { ResolvedReleaseNote, ResolvedReleaseNotes } from './options'
import { formatRepoTag, getIndependentTag, tryGitSync } from '@relizy/core'
import { hasVersionGroups, resolveVersionGroups } from '../groups'
import { matchesPackageName } from '../package-names'
import { getPrivatePackagesMode, readPackages } from '../repo'
import { fillNoteTemplate } from './options'

/** A versioned package of the project, with the config it is released with (the one of its version group) */
export interface NotePackage {
  pkg: ReadPackage
  config: ResolvedRelizyConfig
}

export function isIndependent({ config }: Pick<NotePackage, 'config'>): boolean {
  return config.monorepo?.versionMode === 'independent'
}

/** The tag of a version of a package: its own, or the one of the repository */
export function getVersionTag({ pkg, config }: NotePackage, version: string): string {
  return isIndependent({ config })
    ? getIndependentTag({ name: pkg.name, version })
    : formatRepoTag(config.templates.tagBody, version)
}

/** Every package relizy versions, whatever its version group */
export function getProjectPackages(config: ResolvedRelizyConfig): NotePackage[] {
  const configs = hasVersionGroups(config)
    ? resolveVersionGroups({ config }).map(group => group.config)
    : [config]

  return configs.flatMap(target => readPackages({
    cwd: target.cwd,
    patterns: target.monorepo?.packages,
    ignored: target.monorepo?.ignored,
    privatePackages: getPrivatePackagesMode(target),
  })
    .filter(pkg => pkg.version)
    .map(pkg => ({ pkg, config: target })))
}

export function getNotePackages(note: ResolvedReleaseNote, packages: NotePackage[]): NotePackage[] {
  return packages.filter(({ pkg }) => matchesPackageName(pkg.name, note.packages))
}

/** The names of the packages relizy leaves out: private ones without `monorepo.privatePackages: 'release'`, or `ignored` */
function getLeftOutPackages(config: ResolvedRelizyConfig, packages: NotePackage[]): ReadPackage[] {
  const versioned = new Set(packages.map(({ pkg }) => pkg.name))

  return readPackages({
    cwd: config.cwd,
    patterns: config.monorepo?.packages ?? config.monorepo?.groups?.flatMap(group => group.packages),
    privatePackages: 'release',
  }).filter(pkg => !versioned.has(pkg.name))
}

/**
 * What a note replaces on GitHub or GitLab (`providerRelease`): the release of
 * the root version (`root`), or the one of an independent package (its name)
 */
export type ProviderReleaseTarget = { isRoot: true } | { isRoot: false, packageName: string }

export function getProviderReleaseTarget(note: ResolvedReleaseNote, packages: NotePackage[]): ProviderReleaseTarget | undefined {
  const own = getNotePackages(note, packages)
  const main = note.version
    ? own.find(({ pkg }) => pkg.name === note.version)
    : own.every(entry => !isIndependent(entry)) || own.length === 1
      ? own[0]
      : undefined
  if (!main) {
    return undefined
  }

  return isIndependent(main)
    ? { isRoot: false, packageName: main.pkg.name }
    : { isRoot: true }
}

export function getTargetKey(target: ProviderReleaseTarget): string {
  return target.isRoot
    ? 'root'
    : `package:${target.packageName}`
}

function assertPatterns(note: ResolvedReleaseNote, packages: NotePackage[], leftOut: ReadPackage[]): void {
  for (const pattern of note.packages) {
    if (packages.some(({ pkg }) => matchesPackageName(pkg.name, [pattern]))) {
      continue
    }

    const ignored = leftOut.filter(pkg => matchesPackageName(pkg.name, [pattern]))
    if (ignored.some(pkg => pkg.private)) {
      throw new Error(`Release note "${note.name}": "${pattern}" only matches private packages, which relizy does not version (${ignored.map(pkg => pkg.name).join(', ')}). Set monorepo.privatePackages: 'release' to version them.`)
    }
    throw new Error(ignored.length > 0
      ? `Release note "${note.name}": "${pattern}" only matches packages relizy ignores (${ignored.map(pkg => pkg.name).join(', ')})`
      : `Release note "${note.name}": no package matches "${pattern}" (the ones of the project: ${packages.map(({ pkg }) => pkg.name).join(', ')})`)
  }
}

function assertNotIgnoredByGit(note: ResolvedReleaseNote, cwd: string): void {
  const path = fillNoteTemplate(note.output, { version: '1.0.0' })
  if (tryGitSync(['check-ignore', '--no-index', path], { cwd })) {
    throw new Error(`Release note "${note.name}": git ignores its file (${note.output}), the release commit would not have it. Change output, or the .gitignore.`)
  }
}

/** Fail on a note that cannot be written with the packages of the project, before anything is written */
export function assertReleaseNotePackages({ config, options }: { config: ResolvedRelizyConfig, options: ResolvedReleaseNotes }): void {
  const packages = getProjectPackages(config)
  const leftOut = getLeftOutPackages(config, packages)
  const targets = new Map<string, string>()

  for (const note of options.notes) {
    assertPatterns(note, packages, leftOut)
    assertNotIgnoredByGit(note, config.cwd)

    if (note.version && !getNotePackages(note, packages).some(({ pkg }) => pkg.name === note.version)) {
      throw new Error(`Release note "${note.name}": its version is the one of "${note.version}", which is not one of its packages`)
    }

    if (!note.providerRelease) {
      continue
    }
    const target = getProviderReleaseTarget(note, packages)
    if (!target) {
      throw new Error(`Release note "${note.name}": several packages have their own release, set version to choose the one that takes the note (providerRelease)`)
    }
    const other = targets.get(getTargetKey(target))
    if (other !== undefined) {
      throw new Error(`The release notes "${other}" and "${note.name}" are for the same release (providerRelease): only one can be its text`)
    }
    targets.set(getTargetKey(target), note.name)
  }
}
