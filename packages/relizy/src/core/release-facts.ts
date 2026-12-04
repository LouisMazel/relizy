import type { StagedVersion } from '@relizy/core'
import type { BumpResultTruthy, GitCommit, PackageBase, PostedRelease } from '../types'
import type { ResolvedRelizyConfig } from './config'
import type { AIRewrite, ReleaseLink } from './progress'
import type { ReleaseAI, ReleaseContent, ReleaseGit, ReleasePublish, ReleaseStepReport } from './release-report'
import { collectContributorNames, getCurrentGitBranch, getGitUpstream, getPublishTag, getShortCommitSha, NEW_PACKAGE_MARKER } from '@relizy/core'
import { buildLegacyRegistryTarget, detectPackageManager, resolveRegistryTargetsForPackages } from './npm-registry'
import { getTargetPublishAuth } from './publish-checks'
import { groupChangelogCommits } from './pull-requests'
import { getReleaseUrl } from './social'

/**
 * What the release brings, for its summary and its report: content, git,
 * publication, AI and links
 */

const NPM_REGISTRY_HOST = 'registry.npmjs.org'
/** Above, the install command would be too long to be useful */
const INSTALL_MAX_PACKAGES = 3

/** True when every changelog of the release lists one line per pull request */
function isGroupedByPr(config: ResolvedRelizyConfig): boolean {
  const groups = config.monorepo?.groups

  return groups?.length
    ? groups.every(group => group.changelog?.groupByPr ?? config.changelog?.groupByPr)
    : Boolean(config.changelog?.groupByPr)
}

/** The lines of the changelogs: the commits when they cannot be grouped, a release never fails for a count */
async function getChangelogLines(commits: GitCommit[], config: ResolvedRelizyConfig): Promise<GitCommit[]> {
  if (!isGroupedByPr(config)) {
    return commits
  }

  try {
    return await groupChangelogCommits({
      commits,
      config: {
        ...config,
        changelog: { ...config.changelog, groupByPr: true },
      },
      packagePath: config.cwd,
      // The packages have their own previous release
      from: NEW_PACKAGE_MARKER,
      to: 'HEAD',
    })
  }
  catch {
    return commits
  }
}

/**
 * The changes of the release (each counted once), by kind, and their
 * contributors: its commits, or the lines of its changelogs with `changelog.groupByPr`
 */
export async function getReleaseContent({ bumpResult, config }: { bumpResult: BumpResultTruthy, config: ResolvedRelizyConfig }): Promise<ReleaseContent> {
  const commits = new Map<string, GitCommit>()
  const sources = [
    bumpResult.rootPackage,
    ...(bumpResult.groups ?? []).map(group => group.rootPackage),
    ...bumpResult.bumpedPackages,
  ]

  for (const source of sources) {
    for (const commit of source?.commits ?? []) {
      commits.set(commit.shortHash, commit)
    }
  }

  const list = [
    ...commits.values(),
  ]

  const lines = await getChangelogLines(list, config)

  return {
    commits: list.length,
    features: lines.filter(commit => commit.type === 'feat').length,
    fixes: lines.filter(commit => commit.type === 'fix').length,
    breaking: lines.filter(commit => commit.isBreaking).length,
    contributors: collectContributorNames({ commits: list, noAuthors: config.noAuthors, excludeAuthors: config.excludeAuthors }).length,
  }
}

/**
 * The branch, the release commit (once created) and the remote it is pushed to
 */
export async function getReleaseGit({ config, committed, dryRun }: { config: ResolvedRelizyConfig, committed: boolean, dryRun: boolean }): Promise<ReleaseGit | undefined> {
  try {
    const branch = getCurrentGitBranch(config.cwd)
    const commit = committed && !dryRun
      ? getShortCommitSha(config.cwd)
      : undefined
    const upstream = await getGitUpstream(config.cwd)

    return {
      branch,
      ...(commit
        ? { commit }
        : {}),
      ...(upstream
        ? { remote: upstream.name }
        : {}),
    }
  }
  catch {
    return undefined
  }
}

function getRegistryHost(registry: string | undefined): string {
  if (!registry) {
    return NPM_REGISTRY_HOST
  }

  try {
    return new URL(registry).host
  }
  catch {
    return registry
  }
}

function getVersion(pkg: PackageBase): string {
  return pkg.newVersion || pkg.version
}

/**
 * The dist-tags, the registries and the install command of the published packages
 */
export function getReleasePublish({ config, packages, staged = [] }: { config: ResolvedRelizyConfig, packages: PackageBase[], staged?: StagedVersion[] }): ReleasePublish | undefined {
  if (packages.length === 0) {
    return undefined
  }

  const targets = resolveRegistryTargetsForPackages(packages, config)
  const tags = new Set(packages.map(pkg => getPublishTag(getVersion(pkg), config.publish.tag)))
  const registries = new Set(targets.map(target => getRegistryHost(target.registry)))
  // A staged version is not installable until approved
  const installable = packages.filter(pkg => !isAwaitingApproval(pkg, staged))

  let install: string | undefined
  if (installable.length > 0 && installable.length <= INSTALL_MAX_PACKAGES) {
    const packageManager = config.publish.packageManager ?? detectPackageManager(config.cwd)
    const command = packageManager === 'npm'
      ? 'npm install'
      : `${packageManager} add`
    const versions = installable.map(pkg => `${pkg.name}@${getVersion(pkg)}`)
    install = `${command} ${versions.join(' ')}`
  }

  return {
    tags: [...tags],
    registries: [...registries],
    ...(install
      ? { install }
      : {}),
    ...(staged.length > 0
      ? {
          staged: staged.map(version => ({ ...version })),
          auth: getTargetPublishAuth(config, buildLegacyRegistryTarget(config)).mode,
        }
      : {}),
  }
}

/** The version of the package is staged and not approved yet */
export function isAwaitingApproval(pkg: PackageBase, staged: StagedVersion[]): boolean {
  return staged.some(version => !version.approved && version.name === pkg.name && version.version === getVersion(pkg))
}

/**
 * The npm pages of the published versions, on the npm registry only
 */
export function getNpmLinks({ config, packages }: { config: ResolvedRelizyConfig, packages: PackageBase[] }): ReleaseLink[] {
  return packages
    .filter(pkg => pkg.name && getVersion(pkg))
    .filter(pkg => resolveRegistryTargetsForPackages([pkg], config).some(target => getRegistryHost(target.registry) === NPM_REGISTRY_HOST))
    .map(pkg => ({
      step: 'publish',
      label: `${pkg.name}@${getVersion(pkg)}`,
      url: `https://www.npmjs.com/package/${pkg.name}/v/${getVersion(pkg)}`,
    }))
}

export function getProviderReleaseLinks({ config, postedReleases }: { config: ResolvedRelizyConfig, postedReleases: PostedRelease[] }): ReleaseLink[] {
  return postedReleases.flatMap((release) => {
    const url = getReleaseUrl(config, release.tag)
    return url
      ? [
          { step: 'providerRelease' as const, label: release.tag, url },
        ]
      : []
  })
}

/**
 * The AI rewrites of the release, together
 */
export function getReleaseAI(rewrites: AIRewrite[]): ReleaseAI | undefined {
  if (rewrites.length === 0) {
    return undefined
  }

  // The sum of the calls giving the value, none when no call gives it
  const sum = (key: 'inputTokens' | 'outputTokens' | 'costUsd') => {
    const values = rewrites.map(rewrite => rewrite[key]).filter(value => value !== undefined)
    return values.length > 0
      ? {
          [key]: values.reduce((total, value) => total + value, 0),
        }
      : {}
  }

  return {
    provider: rewrites[0]!.provider,
    rewrites: rewrites.length,
    simulated: rewrites.every(rewrite => rewrite.simulated),
    durationMs: rewrites.reduce((total, rewrite) => total + (rewrite.durationMs ?? 0), 0),
    ...sum('inputTokens'),
    ...sum('outputTokens'),
    ...sum('costUsd'),
  }
}

/**
 * Give each step the links of what it created
 */
export function attachStepLinks(steps: ReleaseStepReport[], links: ReleaseLink[]): void {
  for (const step of steps) {
    const stepLinks = links.filter(link => link.step === step.name).map(({ label, url }) => ({ label, url }))

    if (stepLinks.length > 0) {
      step.links = stepLinks
    }
  }
}
