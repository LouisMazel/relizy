import type { AIChangelogConfig } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import { logger } from '@maz-ui/node'
import { hasVersionGroups, resolveVersionGroups } from '../groups'
import { matchesPackageName } from '../package-names'
import { getPrivatePackagesMode, readPackages } from '../repo'

/**
 * The changelogs the AI rewrites: `ai.changelog.root` and `ai.changelog.packages`
 */

/** The root `CHANGELOG.md`, or the one of a package */
export type ChangelogTarget = { isRoot: true } | { isRoot: false, packageName: string }

function getSelection(config: ResolvedRelizyConfig): Required<Pick<AIChangelogConfig, 'root' | 'packages'>> {
  return {
    root: config.ai?.changelog?.root ?? true,
    packages: config.ai?.changelog?.packages ?? true,
  }
}

/** The changelog is one the AI rewrites, whatever `enabled` says. The only changelog of a single package always is. */
export function isChangelogSelected(config: ResolvedRelizyConfig, target: ChangelogTarget): boolean {
  if (!config.monorepo?.versionMode) {
    return true
  }

  const { root, packages } = getSelection(config)
  if (target.isRoot) {
    return root
  }

  return Array.isArray(packages)
    ? matchesPackageName(target.packageName, packages)
    : packages
}

/** The names of the packages of the config that have a changelog */
function getChangelogPackageNames(config: ResolvedRelizyConfig): string[] {
  return readPackages({
    cwd: config.cwd,
    patterns: config.monorepo?.packages,
    ignored: config.monorepo?.ignored,
    privatePackages: getPrivatePackagesMode(config),
  }).map(pkg => pkg.name)
}

/**
 * True when the config selects a changelog the release can write, before the
 * released packages are known: the root one when it is written, or the one of a
 * package of the project
 */
export function selectsAnyChangelog(config: ResolvedRelizyConfig): boolean {
  if (!config.monorepo?.versionMode) {
    return true
  }

  const { root, packages } = getSelection(config)

  return (root && Boolean(config.changelog?.rootChangelog))
    || (Array.isArray(packages)
      ? getChangelogPackageNames(config).some(name => matchesPackageName(name, packages))
      : packages)
}

/**
 * Warn of the patterns of `ai.changelog.packages` no package matches: a typo
 * would leave a changelog raw in silence. Every version group counts, a pattern
 * of the project can be for one the run leaves out.
 */
export function warnUnknownChangelogPackages(config: ResolvedRelizyConfig, ai?: boolean): void {
  const selections = [config.ai?.changelog, ...(config.monorepo?.groups ?? []).map(group => group.ai?.changelog)]
  if (ai === false || !selections.some(selection => Array.isArray(selection?.packages))) {
    return
  }

  const configs = hasVersionGroups(config)
    ? resolveVersionGroups({ config }).map(group => group.config)
    : [config]
  const patterns = new Set(configs
    .filter(target => ai || target.ai?.changelog?.enabled)
    .map(target => getSelection(target).packages)
    .flatMap(packages => Array.isArray(packages)
      ? packages
      : []))
  const packageNames = configs.flatMap(getChangelogPackageNames)
  const unknown = [...patterns].filter(pattern => !packageNames.some(name => matchesPackageName(name, [pattern])))
  if (unknown.length > 0) {
    const names = unknown.map(pattern => JSON.stringify(pattern)).join(', ')
    logger.warn(`ai.changelog.packages: no package with a changelog matches ${names}`)
  }
}
