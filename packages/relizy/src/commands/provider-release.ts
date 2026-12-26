import type { ResolvedRelizyConfig } from '../core'
import type { BumpResultTruthy, GitProvider, PostedRelease, ProviderReleaseOptions, ProviderReleaseResult } from '../types'
import { logger } from '@maz-ui/node'
import { detectGitProvider, withGitCache } from '@relizy/core'
import { assertVersionGroupsOption, executeHook, getKnownReleaseVersions, getReleaseTargets, github, gitlab, hasVersionGroups, isStepLeftOutByEveryGroup, loadRelizyConfig, resolveVersionGroups } from '../core'
import { aiSafetyCheck, applyAIOverride, isAIProviderReleaseEnabled, isAIRunInRelease } from '../core/ai'
import { runWithEvents } from '../core/events'
import { reportProgress } from '../core/progress'
import { getProviderReleaseLinks } from '../core/release-facts'
import { isCoveredByNotes, loadProviderNotes } from '../core/release-notes/provider'
import { getProviderReleaseStepData } from '../core/step-data'
import { runCommand } from './run-command'

/**
 * True when a provider release of the run uses AI: the `ai` option of the run
 * (`--ai`/`--no-ai`) wins, then the `ai.providerRelease` options of the config
 * and of the version groups that create their releases. Never when every
 * version is a prerelease with `onlyStable`.
 */
function usesAIProviderRelease(config: ResolvedRelizyConfig, ai?: boolean, versions?: string[], hasNotes = false): boolean {
  const isCovered = (targetConfig: ResolvedRelizyConfig) => isCoveredByNotes({ config, targetConfig, isWritten: hasNotes })
  if (ai !== undefined) {
    const targets = hasVersionGroups(config)
      ? resolveVersionGroups({ config }).map(target => target.config).filter(target => target.release.providerRelease !== false)
      : [config]
    return ai && !targets.every(isCovered) && isAIRunInRelease(config, 'providerRelease', versions)
  }

  const usesAI = (targetConfig: ResolvedRelizyConfig) => isAIProviderReleaseEnabled(targetConfig) && !isCovered(targetConfig) && isAIRunInRelease(targetConfig, 'providerRelease', versions)

  if (!hasVersionGroups(config)) {
    return usesAI(config)
  }

  // The groups that create their releases, with their own AI options
  return resolveVersionGroups({ config })
    .filter(group => group.config.release.providerRelease !== false)
    .some(group => usesAI(group.config))
}

export async function providerReleaseSafetyCheck({ config, provider, ai, versions, hasNotes }: {
  config: ResolvedRelizyConfig
  provider?: GitProvider | null
  /**
   * `ai` option of the run, overriding the AI options of the config
   */
  ai?: boolean
  /**
   * The versions released, when known before the run (`getKnownReleaseVersions`)
   */
  versions?: string[]
  /** The release notes that replace the changelogs are read (`loadProviderNotes`) */
  hasNotes?: boolean
}) {
  if (!config.safetyCheck || !config.release.providerRelease) {
    logger.debug('Safety check disabled or provider release disabled')
    return
  }

  if (isStepLeftOutByEveryGroup(config, 'providerRelease')) {
    logger.debug('Every version group is left out of the provider releases (release.providerRelease: false)')
    return
  }

  logger.debug('Start checking provider release config')

  const internalProvider = provider || config.repo?.provider || detectGitProvider(config.cwd)

  // Bitbucket doesn't support releases via API
  if (internalProvider === 'bitbucket') {
    logger.warn('Bitbucket does not support releases via API')
    logger.info('Relizy will skip the release creation step for Bitbucket')
    return
  }

  let token: string | undefined

  if (internalProvider === 'github') {
    token = config.tokens?.github
  }
  else if (internalProvider === 'gitlab') {
    token = config.tokens?.gitlab
  }
  else {
    throw new Error(`Unsupported Git provider: ${internalProvider || 'unknown'}`)
  }

  if (!token) {
    throw new Error(`No token provided for ${internalProvider} - The release will not be published - ${internalProvider === 'github'
      ? 'Log in the GitHub CLI (gh auth login) or set GITHUB_TOKEN, see'
      : 'Please refer to the documentation:'} https://relizy.dev/config/overview#tokens`)
  }

  if (usesAIProviderRelease(config, ai, versions, hasNotes)) {
    await aiSafetyCheck({ config })
  }

  logger.info('provider release config checked successfully')
}

function postProviderReleases({
  provider,
  config,
  bumpResult,
  options,
  dryRun,
}: {
  provider: GitProvider
  config: ResolvedRelizyConfig
  bumpResult: BumpResultTruthy | undefined
  options: Partial<ProviderReleaseOptions>
  dryRun: boolean
}): Promise<PostedRelease[]> {
  const payload = {
    from: config.from || bumpResult?.fromTag,
    to: config.to,
    dryRun,
    config,
    logLevel: config.logLevel,
    bumpResult,
    force: options.force ?? false,
    suffix: options.suffix ?? config.bump.suffix,
  }

  if (provider === 'github') {
    return github(payload)
  }

  if (provider === 'gitlab') {
    return gitlab(payload)
  }

  logger.error(`Unsupported Git provider: ${provider}`)
  return Promise.resolve([])
}

/**
 * Post the releases of the config, or of each version group with the config
 * of the group
 */
async function postReleases({
  provider,
  config,
  options,
  dryRun,
}: {
  provider: GitProvider
  config: ResolvedRelizyConfig
  options: Partial<ProviderReleaseOptions>
  dryRun: boolean
}): Promise<PostedRelease[]> {
  const postedReleases: PostedRelease[] = []

  const targets = getReleaseTargets({
    config,
    bumpResult: options.bumpResult,
    only: options.groups,
    nothing: 'no release to publish',
    leftOut: groupConfig => groupConfig.release.providerRelease === false
      ? 'left out of the provider releases (release.providerRelease: false)'
      : undefined,
  })

  for (const target of targets) {
    if (target.group) {
      // The --ai/--no-ai option wins over the ai options of the group
      applyAIOverride(target.config, options.ai)
    }

    postedReleases.push(...await postProviderReleases({
      provider,
      config: target.config,
      bumpResult: target.bumpResult,
      options,
      dryRun,
    }))
  }

  return postedReleases
}

export function providerRelease(
  options: Partial<ProviderReleaseOptions> = {},
): Promise<ProviderReleaseResult> {
  // One git cache for the run: the same refs and ranges are read for each package and each step
  return runWithEvents(options.onProgress, () => withGitCache(() => runProviderRelease(options)))
}

function runProviderRelease(
  options: Partial<ProviderReleaseOptions> = {},
): Promise<ProviderReleaseResult> {
  let detectedProvider: GitProvider | null = null

  return runCommand({
    name: 'provider-release',
    label: 'Provider release',
    errorMessage: 'Error publishing releases!',
    hook: 'provider-release',
    options,
    loadConfig: async () => {
      const config = await loadRelizyConfig({
        configFile: options.configName,
        profile: options.profile,
        baseConfig: options.config,
        overrides: {
          from: options.from,
          to: options.to,
          tokens: {
            github: options.token,
            gitlab: options.token,
          },
          logLevel: options.logLevel,
          safetyCheck: options.safetyCheck,
        },
      })

      applyAIOverride(config, options.ai)

      return config
    },
    // The release goes on without its provider releases: the error is in the result
    recover: error => ({
      detectedProvider: detectedProvider || 'github',
      postedReleases: [],
      error: error instanceof Error
        ? error.message
        : String(error),
    }),
    run: async ({ config, dryRun, ui, hookContext }) => {
      logger.debug(`Version mode: ${config.monorepo?.versionMode || 'standalone'}`)

      const result = await ui.step({
        name: 'provider-release',
        running: 'Creating the releases',
        done: describeProviderReleaseResult,
        failed: result => Boolean(result.error),
        data: result => getProviderReleaseStepData(config, result),
        run: async (): Promise<ProviderReleaseResult> => {
          detectedProvider = options.provider || config.repo?.provider || detectGitProvider(config.cwd)
          reportProgress('Checking the release')
          // With the config of the project: a note can gather several version groups
          loadProviderNotes({ config, bumpResult: options.bumpResult })
          await providerReleaseSafetyCheck({
            config,
            provider: detectedProvider,
            ai: options.ai,
            versions: getKnownReleaseVersions({ config, bumpResult: options.bumpResult }),
            hasNotes: true,
          })

          await executeHook('before:provider-release', config, dryRun, hookContext)

          logger.start('Start provider release')

          if (!detectedProvider) {
            logger.fail('Unable to detect Git provider. Skipping release publication.')
            throw new Error('Unable to detect Git provider')
          }
          else {
            logger.info(
              options.provider || config.repo?.provider
                ? `Using Git provider: ${detectedProvider}`
                : `Detected Git provider: ${detectedProvider}`,
            )
          }

          assertVersionGroupsOption({ config, groups: options.groups })

          // Skip Bitbucket as it doesn't support releases
          if (detectedProvider === 'bitbucket') {
            logger.warn('⚠️  Bitbucket does not support releases via API')
            logger.info('Skipping release creation for Bitbucket')
            logger.info('Git tags will still be created during the commit step')

            await executeHook('success:provider-release', config, dryRun, hookContext)

            return {
              detectedProvider,
              postedReleases: [],
            }
          }

          const postedReleases = await postReleases({
            provider: detectedProvider,
            config,
            options,
            dryRun,
          })

          await executeHook('success:provider-release', config, dryRun, hookContext)

          return {
            detectedProvider,
            postedReleases,
          }
        },
      })

      const created = result.postedReleases.length
      ui.complete(created === 0
        ? {
            message: describeProviderReleaseResult(result),
            nothing: true,
          }
        : {
            message: `${dryRun ? 'Previewed' : 'Created'} ${describeReleaseCount(result)}`,
            links: getProviderReleaseLinks({ config, postedReleases: result.postedReleases }),
          })

      return result
    },
  })
}

function describeReleaseCount({ detectedProvider, postedReleases }: ProviderReleaseResult): string {
  const host = detectedProvider === 'gitlab'
    ? 'GitLab'
    : 'GitHub'
  return `${postedReleases.length} ${host} ${postedReleases.length === 1
    ? 'release'
    : 'releases'}`
}

/**
 * What the provider release did: `1 GitHub release created`
 */
export function describeProviderReleaseResult(result: ProviderReleaseResult): string {
  if (result.error) {
    return `${result.detectedProvider === 'gitlab'
      ? 'GitLab'
      : 'GitHub'} release failed: ${result.error}`
  }

  if (result.detectedProvider === 'bitbucket') {
    return 'No release on Bitbucket, only the tags'
  }

  return result.postedReleases.length === 0
    ? 'No release to create'
    : `${describeReleaseCount(result)} created`
}
