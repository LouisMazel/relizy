import type { PackageBase } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { logger } from '@maz-ui/node'
import { filterOutPrivatePackages, getIndependentTag, mapWithConcurrency } from '@relizy/core'
import { resolveRegistryTargetsForPackage } from './npm-registry'
import { isVersionPublished } from './npm-versions'

/** The registry is asked about several packages at the same time */
const VERSION_CHECKS_CONCURRENCY = 8

/** A version to publish, on one of the registries of its package */
export interface VersionToPublish {
  /** `name@1.2.3` */
  tag: string
  /** ` (nexus)` when the package has several registries, as the publish names them */
  registry: string
  /** Already there, null when the registry does not tell */
  published: boolean | null
}

/** Ask every registry of the packages whether their new version is already there */
export function getVersionsToPublish({ config, packages, fast = false }: {
  config: ResolvedRelizyConfig
  packages: PackageBase[]
  /**
   * Over HTTP only, and a registry that does not tell is not asked again: an
   * offline run does not wait for each package
   */
  fast?: boolean
}): Promise<VersionToPublish[]> {
  const silentRegistries = new Set<string | undefined>()
  const queries = filterOutPrivatePackages(packages).filter(pkg => pkg.newVersion).flatMap((pkg) => {
    const registryTargets = resolveRegistryTargetsForPackage(pkg, config)

    return registryTargets.map(registryTarget => ({ pkg, registryTarget, isSeveral: registryTargets.length > 1 }))
  })

  return mapWithConcurrency(queries, VERSION_CHECKS_CONCURRENCY, async ({ pkg, registryTarget, isSeveral }) => {
    const version = pkg.newVersion!
    const registry = isSeveral
      ? ` (${registryTarget.name ?? registryTarget.registry ?? 'default'})`
      : ''

    const isSilent = fast && silentRegistries.has(registryTarget.registry)
    const published = isSilent
      ? null
      : await isVersionPublished({
          pkg,
          version,
          config,
          // Only npm and pnpm have a `view` command, with its retries
          packageManager: fast
            ? 'yarn'
            : config.publish.packageManager,
          registryTarget,
          preferHttp: true,
        })

    if (published === null) {
      silentRegistries.add(registryTarget.registry)
    }

    return {
      tag: getIndependentTag({ name: pkg.name, version }),
      registry,
      published,
    }
  })
}

/**
 * Fail before anything is published when a version is already on one of the
 * registries: found in the middle of the publish, it would leave the packages
 * before it published. Nothing to check with `publish.skipExistingVersions`.
 */
export async function assertVersionsAvailable({ config, packages }: { config: ResolvedRelizyConfig, packages: PackageBase[] }): Promise<void> {
  if (config.publish.skipExistingVersions) {
    return
  }

  const versions = await getVersionsToPublish({ config, packages, fast: true })
  const taken = versions.filter(({ published }) => published)

  for (const { tag, registry } of versions.filter(({ published }) => published === null)) {
    logger.debug(`Could not check whether ${tag} is already published${registry}`)
  }

  if (taken.length > 0) {
    throw new Error([
      'These versions are already published, nothing was published:',
      ...taken.map(({ tag, registry }) => `- ${tag}${registry}`),
      'To resume a failed release, re-run it from the same commit with --skip-existing-versions. Otherwise the versions of the package.json files are behind the ones published: set them to the last published ones.',
    ].join('\n'))
  }
}
