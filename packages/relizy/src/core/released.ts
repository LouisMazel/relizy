import type { PackageBase, ReadPackage } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { logger } from '@maz-ui/node'
import { resolveFromTag as coreResolveFromTag, formatRepoTag, getIndependentTag, listTags, tagExists, tryGitSync } from '@relizy/core'
import { getVersionGroupName } from './groups'
import { getPackages } from './repo'

/**
 * The last release, already tagged: what `provider-release` alone creates the
 * provider releases of, after a release whose step failed
 */

/** The release before the current version of a package */
async function getPreviousReleaseTag(pkg: ReadPackage, config: ResolvedRelizyConfig): Promise<string> {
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

function getTagCommit(tag: string, cwd: string): string | undefined {
  return tryGitSync(['rev-parse', `refs/tags/${tag}^{commit}`], { cwd })
}

/** The commit of the last release of HEAD, whatever the packages it released */
function getLastReleaseCommit(cwd: string): string | undefined {
  const last = tryGitSync([
    'describe',
    '--tags',
    '--abbrev=0',
    '--match=*[0-9].[0-9]*.[0-9]*',
    'HEAD',
  ], { cwd })

  return last
    ? getTagCommit(last, cwd)
    : undefined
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
  if (getVersionGroupName(config) && getTagCommit(tag, config.cwd) !== getLastReleaseCommit(config.cwd)) {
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
    config,
    suffix: undefined,
    force: false,
    includeAll: true,
  })
  const lastCommit = getLastReleaseCommit(config.cwd)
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
