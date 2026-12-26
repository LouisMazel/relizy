import type { BumpResultTruthy, PackageBase, ReadPackage } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { logger } from '@maz-ui/node'
import { resolveFromTag as coreResolveFromTag, formatRepoTag, getIndependentTag, getPosixRelativePath, listTags, tagExists, tryGitSync } from '@relizy/core'
import { getVersionGroupName } from './groups'
import { getPackages } from './repo'

/**
 * The last release, already tagged: what `provider-release` alone creates the
 * provider releases of, after a release whose step failed
 */

/**
 * The config to read a release already made with: no next version to compute,
 * the `bump` options (`preid` with the type of another run...) must not fail it
 */
export function getReleasedConfig(config: ResolvedRelizyConfig): ResolvedRelizyConfig {
  return {
    ...config,
    bump: {
      ...config.bump,
      type: 'release',
      preid: undefined,
      suffix: undefined,
    },
  }
}

/** The release before the current version of a package */
export async function getPreviousReleaseTag(pkg: ReadPackage, config: ResolvedRelizyConfig): Promise<string> {
  return config.from || await coreResolveFromTag({
    cwd: config.cwd,
    pkg,
    independent: config.monorepo?.versionMode === 'independent',
    graduating: false,
    released: true,
    tagBody: config.templates.tagBody,
    movedPackages: config.monorepo?.movedPackages,
    logger,
  })
}

export function getTagCommit(tag: string, cwd: string): string | undefined {
  return tryGitSync(['rev-parse', `refs/tags/${tag}^{commit}`], { cwd })
}

const VERSION_GLOB = '[0-9]*.[0-9]*.[0-9]*'

/**
 * The commit of the last release of HEAD, whatever the packages it released:
 * the closest tag of a root version (`templates.tagBody`) or of a package
 * (`name@version`), never another tag of the repository (`deploy-2024.1.0`).
 * With `ref`, the last release this ref has.
 */
export function getLastReleaseCommit({ cwd, templates }: ResolvedRelizyConfig, ref = 'HEAD'): string | undefined {
  const last = tryGitSync([
    'describe',
    '--tags',
    '--abbrev=0',
    `--match=${formatRepoTag(templates.tagBody, VERSION_GLOB)}`,
    `--match=*@${VERSION_GLOB}`,
    ref,
  ], { cwd })

  return last
    ? getTagCommit(last, cwd)
    : undefined
}

/** The version of a package in a commit, none when it is not there */
export function getVersionAt(pkg: Pick<ReadPackage, 'path'>, commit: string, cwd: string): string | undefined {
  // `./`: from `cwd`, which can be a directory of the repository
  const path = [
    '.',
    getPosixRelativePath(cwd, pkg.path),
    'package.json',
  ].filter(Boolean).join('/')
  const content = tryGitSync(['show', `${commit}:${path}`], { cwd })

  try {
    return content
      ? (JSON.parse(content) as { version?: string }).version
      : undefined
  }
  catch {
    return undefined
  }
}

/** The version a package had before the release commit of a tag, none when the commit did not change it */
export function getVersionBeforeRelease(pkg: Pick<ReadPackage, 'path'>, tag: string, cwd: string): string | undefined {
  const before = getVersionAt(pkg, `refs/tags/${tag}^{commit}^`, cwd)

  return before === getVersionAt(pkg, `refs/tags/${tag}^{commit}`, cwd)
    ? undefined
    : before
}

/**
 * The packages the release of a root version bumped, as its bump result lists
 * them: the ones whose version its commit changed. Every package of the version
 * when the commit changed none (bumped in a commit of its own).
 */
export async function getReleasedRootPackages({ config, version, tag, fromTag }: { config: ResolvedRelizyConfig, version: string, tag: string, fromTag: string }): Promise<BumpResultTruthy['bumpedPackages']> {
  const packages = (await getPackages({
    config: getReleasedConfig(config),
    suffix: undefined,
    force: false,
    includeAll: true,
  })).filter(pkg => pkg.version === version)
  const bumped = packages.flatMap((pkg) => {
    const oldVersion = getVersionBeforeRelease(pkg, tag, config.cwd)

    return oldVersion
      ? [
          {
            ...pkg,
            fromTag,
            oldVersion,
            newVersion: version,
          },
        ]
      : []
  })

  return bumped.length > 0
    ? bumped
    : packages.map(pkg => ({
        ...pkg,
        fromTag,
        oldVersion: pkg.version,
        newVersion: version,
      }))
}

/**
 * The root version when it is already tagged: its tag and the one before it.
 * Undefined when it is not, `null` when the last release left its group out.
 */
export async function getReleasedRoot(pkg: ReadPackage, config: ResolvedRelizyConfig): Promise<{ tag: string, from: string } | null | undefined> {
  const tag = formatRepoTag(config.templates.tagBody, pkg.version)
  if (!await tagExists(tag, config.cwd)) {
    return undefined
  }
  if (getVersionGroupName(config) && getTagCommit(tag, config.cwd) !== getLastReleaseCommit(config)) {
    return null
  }

  return { tag, from: await getPreviousReleaseTag({ ...pkg, path: config.cwd }, config) }
}

/**
 * The independent packages of the last release, with the tag before their
 * version. Undefined when a package waits for its tag: the release is not tagged.
 */
export async function getReleasedPackages(config: ResolvedRelizyConfig): Promise<PackageBase[] | undefined> {
  const packages = await getPackages({
    config: getReleasedConfig(config),
    suffix: undefined,
    force: false,
    includeAll: true,
  })
  const lastCommit = getLastReleaseCommit(config)
  const released: PackageBase[] = []
  let tagged = false

  for (const pkg of packages) {
    const tag = getIndependentTag({ name: pkg.name, version: pkg.version })

    if (!await tagExists(tag, config.cwd)) {
      // A package never released has no tag at all
      if ((await listTags({ pattern: `${pkg.name}@*`, cwd: config.cwd })).length > 0) {
        return undefined
      }
      continue
    }

    tagged = true
    if (getTagCommit(tag, config.cwd) === lastCommit) {
      released.push({ ...pkg, newVersion: undefined, fromTag: await getPreviousReleaseTag(pkg, config) })
    }
  }

  return tagged
    ? released
    : undefined
}
