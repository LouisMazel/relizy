import type { BumpResultTruthy } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { ResolvedReleaseNote } from './options'
import type { NotePackage } from './packages'
import { formatRepoTag, getCurrentGitRef, getFirstCommit, isAncestor, isPrerelease, NEW_PACKAGE_MARKER, tagExists, tryGitSync } from '@relizy/core'
import { getVersionGroupName } from '../groups'
import { getLastReleaseCommit, getPreviousReleaseTag, getTagCommit, getVersionAt } from '../released'
import { getPackageCommits } from '../repo'
import { resolveTags } from '../tags'
import { getNotePackages, getVersionTag, isIndependent } from './packages'

/** Where the changes of a package of a note are read */
export interface NoteSource extends NotePackage {
  from: string
  to: string
}

/** The release a note tells about */
export interface NoteRelease {
  /** None when the released packages have different versions: the note is dated */
  version?: string
  isPrerelease: boolean
  /** `YYYY-MM-DD`, UTC as in the changelogs */
  date: string
  /** Already made: its note can be there */
  isPast: boolean
  /** The last of its packages */
  to: string
  sources: NoteSource[]
}

/** The version a package is released with, and its range */
interface PackageRelease extends NoteSource {
  /** Without a change of its own, in a range or a version not tagged yet: only the note named after it is written */
  isUnchanged?: boolean
  version: string
  /** The date of a release already made */
  date?: string
}

function toDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function getRefDate(ref: string, cwd: string): string | undefined {
  const date = tryGitSync(['log', '-1', '--format=%cI', ref], { cwd })
  return date
    ? toDate(new Date(date))
    : undefined
}

/** The packages a bump released */
function getBumpedReleases({ config, packages, bumpResult }: { config: ResolvedRelizyConfig, packages: NotePackage[], bumpResult: BumpResultTruthy }): Map<string, PackageRelease> {
  const bumped = new Map(bumpResult.bumpedPackages.map(pkg => [pkg.name, pkg]))

  return new Map(packages.flatMap(({ pkg, config: packageConfig }) => {
    const result = bumped.get(pkg.name)
    const version = result?.newVersion

    return result && version
      ? [
          [
            pkg.name,
            {
              // Its version before the bump, as the range is read
              pkg: { ...pkg, version: result.oldVersion },
              config: packageConfig,
              version,
              from: config.from || result.fromTag || getFirstCommit(config.cwd),
              to: config.to || getCurrentGitRef(config.cwd),
            },
          ] as const,
        ]
      : []
  }))
}

/** A package whose version is its current one, or the one of `config.to`: undefined when it was not there yet */
async function getPackageRelease({ config, entry }: { config: ResolvedRelizyConfig, entry: NotePackage }): Promise<(PackageRelease & { tag?: string }) | undefined> {
  const { cwd, from, to } = config
  const version = to
    ? getVersionAt(entry.pkg, to, cwd)
    : entry.pkg.version
  if (!version) {
    return undefined
  }

  const pkg = { ...entry.pkg, version }
  const tag = getVersionTag(entry, version)
  const isTagged = await tagExists(tag, cwd)
  // A package of the repository version starts where the repository does
  const ranged = isIndependent(entry)
    ? pkg
    : { ...pkg, path: cwd }
  const start = from || (isTagged
    ? await getPreviousReleaseTag(ranged, entry.config)
    : (await resolveTags<'changelog'>({
        config: entry.config,
        step: 'changelog',
        pkg: ranged,
        newVersion: version,
      })).from)
  // Never what came after a version already released
  const end = to || (isTagged
    ? tag
    : undefined)

  // Released before the range
  if (from && end && await isAncestor(end, from, cwd)) {
    return undefined
  }

  return {
    pkg,
    config: entry.config,
    version,
    from: start,
    to: end ?? getCurrentGitRef(cwd),
    date: end && getRefDate(end, cwd),
    ...(isTagged && { tag }),
  }
}

/** The packages the release of the current versions, or of `config.to`, released */
async function getCurrentReleases({ config, packages }: { config: ResolvedRelizyConfig, packages: NotePackage[] }): Promise<Map<string, PackageRelease>> {
  const { cwd, from, to } = config
  const releaseCommit = getLastReleaseCommit(config, to)
  const releases = new Map<string, PackageRelease>()
  const current: (PackageRelease & { tag?: string })[] = []
  for (const entry of packages) {
    const release = await getPackageRelease({ config, entry })
    if (release) {
      current.push(release)
    }
  }

  // Bumped since the last release: the release to come is theirs only. A
  // package never released is not one of them, its version did not move.
  const isPending = ({ tag, pkg, version }: typeof current[number]) => !tag
    && (!releaseCommit || getVersionAt(pkg, releaseCommit, cwd) !== version)
  const hasPending = !from && current.some(isPending)

  for (const release of current) {
    const { tag, ...rest } = release
    if (!from && (hasPending ? !isPending(release) : !tag)) {
      continue
    }

    // A range asked, or a version not tagged yet: a package is released with its changes
    const isReleased = tag && !from
      ? getTagCommit(tag, cwd) === releaseCommit
      : (await getPackageCommits({
          pkg: rest.pkg,
          from: rest.from,
          to: rest.to,
          config: rest.config,
          changelog: true,
        })).length > 0
    if (isReleased || !tag || from) {
      releases.set(rest.pkg.name, { ...rest, isUnchanged: !isReleased })
    }
  }

  return releases
}

/** The releases of the run by package: the ones of the bump, else the current versions */
export async function getPackageReleases({ config, packages, bumpResult, groups }: { config: ResolvedRelizyConfig, packages: NotePackage[], bumpResult?: BumpResultTruthy, groups?: string[] }): Promise<Map<string, PackageRelease>> {
  const candidates = groups?.length
    ? packages.filter(entry => groups.includes(getVersionGroupName(entry.config) ?? ''))
    : packages

  return bumpResult
    ? getBumpedReleases({ config, packages: candidates, bumpResult })
    : await getCurrentReleases({ config, packages: candidates })
}

/**
 * Where the note of a package starts: its previous release. A `selective`
 * package starts at the last release of the repository, which can have left it
 * out: the version it had then tells its own last one.
 */
async function getMainStart(release: PackageRelease, config: ResolvedRelizyConfig): Promise<string> {
  const { from, pkg } = release
  if (config.from || from === NEW_PACKAGE_MARKER || isIndependent(release)) {
    return from
  }

  const version = getVersionAt(pkg, from, config.cwd)
  const tag = version && formatRepoTag(release.config.templates.tagBody, version)

  // A package added later, with a version the repository already had, was not in that release
  const isLastRelease = tag && getVersionAt(pkg, tag, config.cwd) === version && await tagExists(tag, config.cwd) && await isAncestor(tag, from, config.cwd)

  return isLastRelease
    ? tag
    : from
}

/** The release the other ones are before */
async function getLastRelease(releases: PackageRelease[], cwd: string): Promise<PackageRelease> {
  let last = releases[0]!
  for (const release of releases.slice(1)) {
    if (release.to !== last.to && await isAncestor(last.to, release.to, cwd)) {
      last = release
    }
  }
  return last
}

/** The release a note tells about, undefined when none of its packages (or not the one of its version) is released */
export async function getNoteRelease({ note, config, packages, releases }: {
  note: ResolvedReleaseNote
  config: ResolvedRelizyConfig
  packages: NotePackage[]
  releases: Map<string, PackageRelease>
}): Promise<NoteRelease | undefined> {
  const own = getNotePackages(note, packages)
  const today = toDate(new Date())

  if (note.version) {
    const main = releases.get(note.version)
    if (!main) {
      return undefined
    }

    const from = await getMainStart(main, config)
    const { to } = main
    return {
      version: main.version,
      isPrerelease: isPrerelease(main.version),
      date: main.date ?? today,
      isPast: Boolean(main.date),
      to,
      sources: own.map(entry => ({ ...entry, from, to })),
    }
  }

  const released = own.flatMap(({ pkg }) => releases.get(pkg.name) ?? []).filter(({ isUnchanged }) => !isUnchanged)
  const [first] = released
  if (!first) {
    return undefined
  }

  const last = await getLastRelease(released, config.cwd)
  // Packages with versions of their own can reach the same one in two releases: their note is dated
  const hasSharedVersion = own.length === 1 || !own.some(isIndependent)

  return {
    version: hasSharedVersion && released.every(({ version }) => version === first.version)
      ? first.version
      : undefined,
    isPrerelease: released.every(({ version }) => isPrerelease(version)),
    date: last.date ?? today,
    isPast: Boolean(last.date),
    to: last.to,
    sources: released.map(({ pkg, config: packageConfig, from, to }) => ({ pkg, config: packageConfig, from, to })),
  }
}
