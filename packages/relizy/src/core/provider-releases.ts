import type { BumpResultTruthy, PackageBase, PostedRelease, ProviderReleaseOptions } from '../types'
import type { ResolvedRelizyConfig } from './config'
import type { RootPackage } from './repo'
import { logger } from '@maz-ui/node'
import { extractVersionFromTag, filterPrivatePackagesUnlessIncluded, formatRepoTag, getFirstCommit, getIndependentTag, isBumpedPackage, isPrerelease } from '@relizy/core'
import { generateAIProviderReleaseBody, isAIProviderReleaseEnabled, isAIRewritingVersion } from './ai'
import { generateChangelog } from './changelog'
import { loadRelizyConfig } from './config'
import { addReleaseCredit } from './credit'
import { reportProgress, showPreview } from './progress'
import { getProviderNote } from './release-notes/provider'
import { getReleasedConfig, getReleasedPackages, getReleasedRoot } from './released'
import { getPrivatePackagesMode, getRootPackage, readPackageJson } from './repo'
import { getReleaseUrl } from './social'
import { resolveTags } from './tags'
import { getPackagesOrBumpedPackages } from './utils'

/**
 * The releases of a git provider (GitHub, GitLab), the same flow for each: the
 * tags, the notes (changelog, AI), the dry-run preview and the summary. The
 * provider only checks its config and creates a release.
 */

/** A release to create, its tag named after its version */
export interface ProviderRelease {
  tag: string
  notes: string
  prerelease: boolean
}

export interface ReleaseProvider {
  /** In the logs and the previews: `GitHub`, `GitLab` */
  name: string
  /** The token of `tokens` the `token` option overrides */
  tokenKey: 'github' | 'gitlab'
  /** Whether the provider flags the prereleases, shown in the preview */
  flagsPrereleases: boolean
  /** Throws when the config cannot create the releases (repository, token) */
  check: (config: ResolvedRelizyConfig) => void
  create: (args: { config: ResolvedRelizyConfig, release: ProviderRelease, dryRun: boolean }) => Promise<unknown>
}

async function postRelease({
  provider,
  config,
  release: { notes, ...rest },
  dryRun,
}: {
  provider: ReleaseProvider
  config: ResolvedRelizyConfig
  release: ProviderRelease
  dryRun: boolean
}): Promise<void> {
  const release = {
    ...rest,
    notes: addReleaseCredit(config, notes),
  }
  logger.debug(`Creating release for ${release.tag}${release.prerelease ? ' (prerelease)' : ''}`)

  if (dryRun) {
    logger.info(`[dry-run] Publish ${provider.name} release for ${release.tag}`)
    showPreview({
      title: `${provider.name} release ${release.tag}`,
      meta: provider.flagsPrereleases && release.prerelease
        ? ['Prerelease']
        : [],
      content: release.notes,
    })
    return
  }

  logger.debug(`Publishing release ${release.tag} to ${provider.name}...`)
  reportProgress(`Creating the ${provider.name} release ${release.tag}`)
  await provider.create({ config, release, dryRun })

  const url = getReleaseUrl(config, release.tag)
  if (url) {
    logger.info(`${provider.name} release: ${url}`)
  }
}

/**
 * True when the AI rewrites the notes of this version: off for a prerelease
 * with `ai.providerRelease.onlyStable` (or `ai.onlyStable`)
 */
function usesAIForVersion(config: ResolvedRelizyConfig, version: string): boolean {
  if (!isAIProviderReleaseEnabled(config)) {
    return false
  }

  if (!isAIRewritingVersion(config, 'providerRelease', version)) {
    logger.info(`Skipping the AI for the notes of the prerelease ${version} (onlyStable of the AI)`)
    return false
  }

  return true
}

async function postPackageRelease({
  provider,
  pkg,
  config,
  dryRun,
}: {
  provider: ReleaseProvider
  pkg: PackageBase
  config: ResolvedRelizyConfig
  dryRun: boolean
}): Promise<PostedRelease | undefined> {
  const newVersion = (isBumpedPackage(pkg) && pkg.newVersion) || pkg.version

  const from = config.from || pkg.fromTag
  const to = getIndependentTag({ version: newVersion, name: pkg.name })

  // The release note of the product, instead of the changelog
  const note = getProviderNote({ isRoot: false, packageName: pkg.name })
  if (note) {
    const prerelease = isPrerelease(newVersion)
    await postRelease({
      provider,
      config,
      release: { tag: to, notes: note, prerelease },
      dryRun,
    })
    return { name: pkg.name, tag: to, version: newVersion, prerelease }
  }

  if (!from) {
    logger.warn(`No from tag found for ${pkg.name}, skipping release`)
    return undefined
  }

  logger.debug(`Processing ${pkg.name}: ${from} → ${dryRun ? 'HEAD' : to}`)

  // Pass `from` via `pkg.fromTag` so `generateChangelog` resolves the right
  // git range without overriding `config.to` (which would otherwise leak the
  // not-yet-created future tag into `git log`).
  const changelogPackage = { ...pkg, fromTag: from }

  // The full notes always hold the compare link: the body alone tells whether there is anything to release
  const bodyOnly = await generateChangelog({
    pkg: changelogPackage,
    config,
    dryRun,
    newVersion,
    include: {
      title: false,
      compareLink: false,
      body: true,
      contributors: false,
    },
  })

  if (!bodyOnly.trim()) {
    logger.warn(`No changelog found for ${pkg.name}`)
    return undefined
  }

  reportProgress(`Writing the notes of ${to}`)
  const notes = await generateChangelog({
    pkg: changelogPackage,
    config,
    dryRun,
    newVersion,
    include: {
      title: false,
      compareLink: true,
      body: true,
      contributors: true,
    },
    transformBody: usesAIForVersion(config, newVersion)
      ? (body, lines) => generateAIProviderReleaseBody({
          config,
          rawBody: body,
          changelog: { lines, packagePath: pkg.path },
          label: to,
          tag: to,
          context: { project: pkg.name, version: newVersion, previousVersion: extractVersionFromTag(from, pkg.name) || undefined },
          dryRun,
        })
      : undefined,
  })

  const release = {
    tag: to,
    notes,
    prerelease: isPrerelease(newVersion),
  }
  await postRelease({ provider, config, release, dryRun })

  return {
    name: pkg.name,
    tag: to,
    version: newVersion,
    prerelease: release.prerelease,
  }
}

async function postIndependentReleases({
  provider,
  config,
  dryRun,
  bumpResult,
  force,
  suffix,
}: {
  provider: ReleaseProvider
  config: ResolvedRelizyConfig
  dryRun: boolean
  bumpResult: BumpResultTruthy | undefined
  force: boolean
  suffix: string | undefined
}): Promise<PostedRelease[]> {
  const released = bumpResult
    ? undefined
    : await getReleasedPackages(config)
  const packages = filterPrivatePackagesUnlessIncluded(released ?? await getPackagesOrBumpedPackages({
    config,
    bumpResult,
    suffix,
    force,
    dryRun,
  }), getPrivatePackagesMode(config))

  logger.info(`Creating ${packages.length} ${provider.name} release(s)`)

  const postedReleases: PostedRelease[] = []

  for (const pkg of packages) {
    const posted = await postPackageRelease({
      provider,
      pkg,
      config: released
        // The commits made since the release are not its own
        ? {
            ...config,
            to: getIndependentTag({ name: pkg.name, version: pkg.version }),
          }
        : config,
      dryRun,
    })
    if (posted) {
      postedReleases.push(posted)
    }
  }

  if (postedReleases.length === 0) {
    logger.warn('No releases created')
  }
  else {
    logger.success(`Releases ${postedReleases.map(r => r.tag).join(', ')} published to ${provider.name}!`)
  }

  return postedReleases
}

async function postRootRelease({
  provider,
  config,
  dryRun,
  rootPackage,
  bumpResult,
}: {
  provider: ReleaseProvider
  config: ResolvedRelizyConfig
  dryRun: boolean
  rootPackage: RootPackage
  bumpResult: BumpResultTruthy | undefined
}): Promise<PostedRelease[]> {
  const newVersion = bumpResult?.newVersion || rootPackage.newVersion || rootPackage.version
  const to = formatRepoTag(config.templates.tagBody, newVersion)
  const from = config.from || rootPackage.fromTag || getFirstCommit(config.cwd)

  reportProgress(`Writing the notes of ${to}`)
  // The release note of the product, instead of the changelog
  const notes = getProviderNote({ isRoot: true }) ?? await generateChangelog({
    pkg: { ...rootPackage, fromTag: from },
    config,
    dryRun,
    newVersion,
    include: {
      title: false,
      compareLink: true,
      body: true,
      contributors: true,
    },
    transformBody: usesAIForVersion(config, newVersion)
      ? (body, lines) => generateAIProviderReleaseBody({
          config,
          rawBody: body,
          changelog: { lines, packagePath: rootPackage.path },
          label: to,
          tag: to,
          context: { project: config.projectName || rootPackage.name, version: newVersion, previousVersion: extractVersionFromTag(from) || bumpResult?.oldVersion },
          dryRun,
        })
      : undefined,
  })

  const release = {
    tag: to,
    notes,
    prerelease: isPrerelease(newVersion),
  }
  await postRelease({ provider, config, release, dryRun })

  logger.success(`Release ${to} published to ${provider.name}!`)

  return [
    {
      name: to,
      tag: to,
      version: to,
      prerelease: release.prerelease,
    },
  ]
}

/**
 * Creates the releases of a provider: one per package in `independent` mode,
 * one for the root version otherwise
 */
export async function postProviderReleases(provider: ReleaseProvider, options: Partial<ProviderReleaseOptions> = {}): Promise<PostedRelease[]> {
  try {
    const dryRun = options.dryRun ?? false
    logger.debug(`Dry run: ${dryRun}`)

    const config = await loadRelizyConfig({
      configFile: options.configName,
      profile: options.profile,
      baseConfig: options.config,
      overrides: {
        from: options.from,
        to: options.to,
        logLevel: options.logLevel,
        tokens: {
          [provider.tokenKey]: options.token,
        },
      },
    })

    logger.debug(`${provider.name} token: ${config.tokens[provider.tokenKey] ? '✓ provided' : '✗ missing'}`)
    provider.check(config)

    const force = options.force ?? false

    if (config.monorepo?.versionMode === 'independent') {
      return await postIndependentReleases({
        provider,
        config,
        dryRun,
        bumpResult: options.bumpResult,
        force,
        suffix: options.suffix ?? config.bump.suffix,
      })
    }

    const rootPackageBase = readPackageJson(config.cwd)

    if (!rootPackageBase) {
      throw new Error('Failed to read root package.json')
    }

    const released = options.bumpResult
      ? undefined
      : await getReleasedRoot(rootPackageBase, config)

    if (released === null) {
      logger.info('The last release left the root version out: no release to create')
      return []
    }
    if (released) {
      const releasedConfig = {
        ...getReleasedConfig(config),
        to: released.tag,
      }
      const rootPackage = await getRootPackage({
        config: releasedConfig,
        force: false,
        suffix: undefined,
        changelog: true,
        from: released.from,
        to: released.tag,
        dryRun,
      })

      return await postRootRelease({
        provider,
        config: releasedConfig,
        dryRun,
        // The version released, not the next one
        rootPackage: { ...rootPackage, newVersion: rootPackageBase.version },
        bumpResult: undefined,
      })
    }

    const newVersion = options.bumpResult?.newVersion || rootPackageBase.version

    const { from, to } = await resolveTags<'provider-release'>({
      config,
      step: 'provider-release',
      newVersion,
      pkg: rootPackageBase,
    })

    const rootPackage = options.bumpResult?.rootPackage || await getRootPackage({
      config,
      force,
      suffix: options.suffix ?? config.bump.suffix,
      changelog: true,
      from,
      to,
      dryRun,
    })

    return await postRootRelease({
      provider,
      config,
      dryRun,
      rootPackage,
      bumpResult: options.bumpResult,
    })
  }
  catch (error) {
    logger.error(`Error publishing ${provider.name} release:`, error)
    throw error
  }
}
