import type { BumpResultTruthy, SocialTemplateVariables, VersionMode } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { extractVersionFromRepoTag, extractVersionFromTag, formatRepoTag, getFirstCommit, getIndependentTag, isPrerelease, NEW_PACKAGE_MARKER } from '@relizy/core'
import { readPackageJson } from './repo'

export interface ReleaseOverviewPackage {
  name: string
  /**
   * Version the release compares against: the version of the previous tag
   * (the last stable one for a graduation), else the version before the bump.
   * The new version for the first stable release of a package: nothing to compare with
   */
  oldVersion: string
  newVersion: string
  /**
   * Release tag of the package: its own tag in an `independent` group, the
   * repository tag otherwise
   */
  tag: string
  private: boolean
}

export interface ReleaseOverviewGroup {
  /**
   * Name of the version group, undefined without `monorepo.groups`
   */
  name?: string
  /**
   * Title of the version group, the project name without `monorepo.groups`
   */
  title: string
  versionMode: VersionMode
  /**
   * New version of a `unified`/`selective` group (the root version)
   */
  version?: string
  /**
   * Version a `unified`/`selective` group compares against
   */
  oldVersion?: string
  /**
   * Repository tag of a `unified`/`selective` group
   */
  tag?: string
  /**
   * Released packages, sorted by name
   */
  packages: ReleaseOverviewPackage[]
}

/**
 * What a release ships, by version group: the data the outputs presenting a
 * release (social posts, PR comment) are rendered from.
 */
export interface ReleaseOverview {
  projectName: string
  /**
   * The `unified`/`selective` group first, then the other groups in the order of the config
   */
  groups: ReleaseOverviewGroup[]
}

/**
 * A version line of a release: the version of a `unified`/`selective` group,
 * or a package of an `independent` group.
 */
export interface ReleaseLine {
  /**
   * The project name for a `unified`/`selective` group, the package name otherwise
   */
  name: string
  version: string
  tag: string
  group: ReleaseOverviewGroup
}

function getProjectName(config: ResolvedRelizyConfig): string {
  return config.projectName || readPackageJson(config.cwd)?.name || ''
}

/** The first commit of the repository, undefined out of a git repository */
function findFirstCommit(cwd: string): string | undefined {
  try {
    return getFirstCommit(cwd)
  }
  catch {
    return undefined
  }
}

/**
 * The first stable release of what only had prereleases, nothing to compare
 * with: a package starts at its creation, a repository at its first commit
 */
export function isFirstStableRelease({ fromTag, oldVersion, newVersion }: { fromTag?: string, oldVersion?: string, newVersion?: string }, config: ResolvedRelizyConfig): boolean {
  return Boolean(fromTag && oldVersion && newVersion)
    && !config.from
    && isPrerelease(oldVersion!)
    && !isPrerelease(newVersion!)
    && (fromTag === NEW_PACKAGE_MARKER || fromTag === findFirstCommit(config.cwd))
}

/** The version of a repository tag: of its template, or of the default one */
function getRepoTagVersion(tag: string, config: ResolvedRelizyConfig): string | undefined {
  return extractVersionFromRepoTag(tag, config.templates.tagBody)
    || (/^v?\d+\.\d+\.\d+/.test(tag)
      ? extractVersionFromTag(tag)
      : undefined)
    || undefined
}

/**
 * The previous released version a release compares with, so a graduation shows
 * `6.15.0 → 6.16.0` rather than `6.16.0-beta.5 → 6.16.0`
 */
export function getComparedVersion({ pkg, config, independent = false }: {
  pkg: { name?: string, fromTag?: string, oldVersion?: string, newVersion?: string }
  config: ResolvedRelizyConfig
  independent?: boolean
}): string | undefined {
  if (isFirstStableRelease(pkg, config)) {
    return pkg.newVersion
  }
  if (!pkg.fromTag) {
    return pkg.oldVersion
  }
  if (independent && pkg.fromTag.startsWith(`${pkg.name}@`)) {
    return pkg.fromTag.slice(`${pkg.name}@`.length)
  }

  // A repository release an independent package starts at gave it its version. With `--from`, the tag can be any tag
  const version = independent && config.from
    ? undefined
    : getRepoTagVersion(pkg.fromTag, config) ?? (independent
      ? undefined
      : extractVersionFromTag(pkg.fromTag, pkg.name))

  return version || pkg.oldVersion
}

function toOverviewPackage({ pkg, tag, config, independent = false }: {
  pkg: BumpResultTruthy['bumpedPackages'][number]
  tag: string
  config: ResolvedRelizyConfig
  independent?: boolean
}): ReleaseOverviewPackage {
  const newVersion = pkg.newVersion || pkg.version

  return {
    name: pkg.name,
    oldVersion: getComparedVersion({ pkg, config, independent }) || pkg.oldVersion,
    newVersion,
    tag,
    private: pkg.private,
  }
}

function toOverviewGroup({
  config,
  result,
  name,
  title,
  versionMode,
}: {
  config: ResolvedRelizyConfig
  result: Omit<BumpResultTruthy, 'groups'>
  name?: string
  title: string
  versionMode: VersionMode
}): ReleaseOverviewGroup {
  const packages = result.bumpedPackages.toSorted((a, b) => a.name.localeCompare(b.name))

  if (versionMode === 'independent') {
    return {
      name,
      title,
      versionMode,
      packages: packages
        .filter(pkg => pkg.newVersion)
        .map(pkg => toOverviewPackage({
          pkg,
          tag: getIndependentTag({ name: pkg.name, version: pkg.newVersion! }),
          config,
          independent: true,
        })),
    }
  }

  const version = result.newVersion || readPackageJson(config.cwd)?.version || ''
  const tag = formatRepoTag(config.templates.tagBody, version)

  return {
    name,
    title,
    versionMode,
    version,
    oldVersion: getComparedVersion({ pkg: result, config }),
    tag,
    packages: packages.map(pkg => toOverviewPackage({ pkg, tag, config })),
  }
}

/**
 * Build the overview of a release from its bump result: one group per version
 * group that bumped, or a single group for the config without `monorepo.groups`.
 */
export function getReleaseOverview({ config, bumpResult }: {
  config: ResolvedRelizyConfig
  bumpResult: BumpResultTruthy
}): ReleaseOverview {
  const projectName = getProjectName(config)

  if (!bumpResult.groups) {
    return {
      projectName,
      groups: [
        toOverviewGroup({
          config,
          result: bumpResult,
          title: projectName,
          versionMode: config.monorepo?.versionMode ?? 'unified',
        }),
      ],
    }
  }

  // The unified/selective group owns the root version: it comes first
  const groups = bumpResult.groups.toSorted((a, b) => Number(a.versionMode === 'independent') - Number(b.versionMode === 'independent'))

  return {
    projectName,
    groups: groups.map(group => toOverviewGroup({
      config,
      result: group,
      name: group.name,
      title: group.title,
      versionMode: group.versionMode,
    })),
  }
}

/**
 * The overview without the private packages (never published): an
 * `independent` group without public package is left out.
 */
export function withoutPrivatePackages(overview: ReleaseOverview): ReleaseOverview {
  return {
    ...overview,
    groups: overview.groups
      .map(group => ({
        ...group,
        packages: group.packages.filter(pkg => !pkg.private),
      }))
      .filter(group => group.versionMode !== 'independent' || group.packages.length > 0),
  }
}

/**
 * The version lines of a release, in the order of its groups
 */
export function getReleaseLines(overview: ReleaseOverview): ReleaseLine[] {
  return overview.groups.flatMap((group): ReleaseLine[] => {
    if (group.versionMode === 'independent') {
      return group.packages.map(pkg => ({
        name: pkg.name,
        version: pkg.newVersion,
        tag: pkg.tag,
        group,
      }))
    }

    return group.version
      ? [
          {
            name: overview.projectName,
            version: group.version,
            tag: group.tag!,
            group,
          },
        ]
      : []
  })
}

/**
 * `<name> <version> is out!` when a single version line is released,
 * `New releases of <project>` otherwise.
 */
export function getReleaseTitle(overview: ReleaseOverview): string {
  const lines = getReleaseLines(overview)

  return lines.length === 1
    ? `${lines[0]!.name} ${lines[0]!.version} is out!`
    : `New releases of ${overview.projectName}`
}

/**
 * Variables of the social templates (`templates.twitterMessage`,
 * `templates.slackMessage`) describing the release.
 */
export function getSocialTemplateVariables({ overview, releaseUrl, changelogUrl }: {
  overview: ReleaseOverview
  releaseUrl?: string
  changelogUrl?: string
}): SocialTemplateVariables {
  const lines = getReleaseLines(overview)
  const packages = overview.groups.flatMap(group => group.packages)

  return {
    projectName: overview.projectName,
    releaseTitle: getReleaseTitle(overview),
    newVersion: lines.length === 1
      ? lines[0]!.version
      : '',
    packageList: packages.map(pkg => `${pkg.name}@${pkg.newVersion}`).join(', '),
    packageCount: String(packages.length),
    releaseUrl,
    changelogUrl,
  }
}

/**
 * Replace every `{{variable}}` of a template. An undefined variable is
 * replaced with an empty string, an unknown one is left as is.
 */
export function fillTemplate(template: string, variables: Record<string, string | undefined>): string {
  return Object.entries(variables).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, value ?? ''),
    template,
  )
}

/** A line of a template holding only a URL placeholder */
const URL_LINE_REGEX = /^\s*\{\{(releaseUrl|changelogUrl)\}\}\s*$/

/**
 * Fill a social template (`templates.twitterMessage`, `templates.slackMessage`):
 * the URLs not set are removed, with their line when they are alone on it.
 */
export function fillSocialTemplate(template: string, variables: SocialTemplateVariables, extraVariables: Record<string, string | undefined> = {}): string {
  const values: Record<string, string | undefined> = {
    releaseUrl: undefined,
    changelogUrl: undefined,
    ...variables,
    ...extraVariables,
  }
  const lines = template.split('\n').filter((line) => {
    const name = URL_LINE_REGEX.exec(line)?.[1]
    return !name || Boolean(values[name])
  })

  return fillTemplate(lines.join('\n'), values)
}

/**
 * Tag of the release linked by the posts: the tag of its only version line,
 * else the repository tag of its `unified`/`selective` group.
 */
export function getReleaseTag(overview: ReleaseOverview): string | undefined {
  const lines = getReleaseLines(overview)

  if (lines.length === 1) {
    return lines[0]!.tag
  }

  return overview.groups.find(group => group.versionMode !== 'independent' && group.version)?.tag
}

/**
 * The overview restricted to the version lines to keep (e.g. the stable ones):
 * a `unified`/`selective` group is left out when its line is, an `independent`
 * group keeps the packages of the kept lines.
 */
export function keepReleaseLines(overview: ReleaseOverview, keep: (line: ReleaseLine) => boolean): ReleaseOverview {
  const keptLines = getReleaseLines(overview).filter(keep)

  return {
    ...overview,
    groups: overview.groups.flatMap((group) => {
      const groupLines = keptLines.filter(line => line.group === group)

      if (group.versionMode !== 'independent') {
        return groupLines.length > 0
          ? [group]
          : []
      }

      const packages = group.packages.filter(pkg => groupLines.some(line => line.name === pkg.name))

      return packages.length > 0
        ? [
            { ...group, packages },
          ]
        : []
    }),
  }
}
