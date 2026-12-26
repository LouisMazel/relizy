import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../core'
import type { BumpResultTruthy, ChangelogConfig, ChangelogOptions, PackageBase } from '../types'
import { join } from 'node:path'
import { logger } from '@maz-ui/node'
import { aggregateIndependentChangelogs, extractVersionFromTag, plural, withGitCache } from '@relizy/core'
import { assertVersionGroupsOption, executeFormatCmd, executeHook, generateChangelog, getKnownReleaseVersions, getPackagesOrBumpedPackages, getReleaseTargets, getRootPackage, loadRelizyConfig, readPackageJson, resolveTags, writeChangelogToFile } from '../core'
import { aiSafetyCheck, applyAIOverride, generateAIChangelogBody, isAIChangelogEnabled, isAIRewritingVersion, isChangelogSelected, usesAIChangelog, warnUnknownChangelogPackages } from '../core/ai'
import { runWithEvents } from '../core/events'
import { relativePath } from '../core/package-sets'
import { showPreview } from '../core/progress'
import { clearChangelogFiles, recordChangelogFile, takeChangelogFiles } from '../core/step-data'
import { runCommand } from './run-command'

/**
 * The AI rewrite of the changes of a changelog (`ai.changelog`), undefined when the AI does not write it
 */
function getAIRewrite({ config, isRoot = false, isSelected, packageName, packagePath, project, version, previousVersion, dryRun }: {
  config: ResolvedRelizyConfig
  isRoot?: boolean
  /** The changelog is one of `ai.changelog.root` and `ai.changelog.packages` */
  isSelected: boolean
  packageName: string
  packagePath: string
  project: string
  version: string
  previousVersion?: string
  dryRun: boolean
}): ((body: string, lines: GitCommit[]) => Promise<string>) | undefined {
  if (!isAIChangelogEnabled(config) || !isSelected) {
    return undefined
  }

  if (!isAIRewritingVersion(config, 'changelog', version)) {
    logger.info(`Skipping the AI for the changelog of the prerelease ${version} (onlyStable of the AI)`)
    return undefined
  }

  return (rawBody, lines) => generateAIChangelogBody({
    config,
    rawBody,
    changelog: { lines, packagePath },
    packageName,
    isRoot,
    context: { project, version, previousVersion },
    dryRun,
  })
}

/** The writes of the root `CHANGELOG.md`, one per version group, run once every group has generated its changelogs */
type RootWrites = (() => void)[]

/**
 * Write the changelog entry of a package (only shown in dry-run), recorded for
 * the data of the step: its path. With `rootWrites`, it is written later.
 */
function writeChangelog({ config, pkg, changelog, dryRun, rootWrites }: {
  config: ResolvedRelizyConfig
  pkg: Parameters<typeof writeChangelogToFile>[0]['pkg']
  changelog: string
  dryRun: boolean
  rootWrites?: RootWrites
}): string {
  const path = join(pkg.path, 'CHANGELOG.md')
  const write = () => {
    writeChangelogToFile({
      cwd: config.cwd,
      pkg,
      changelog,
      dryRun,
    })
  }

  if (rootWrites) {
    rootWrites.push(write)
  }
  else {
    write()
  }

  recordChangelogFile({
    file: relativePath(config.cwd, path),
    packageName: pkg.name,
    content: changelog,
  })

  return path
}

async function generateIndependentRootChangelog({
  packages,
  config,
  dryRun,
  rootWrites,
  getPackageChangelog,
}: {
  packages: PackageBase[]
  config: ResolvedRelizyConfig
  dryRun: boolean
  rootWrites: RootWrites
  /** The section of a package, the text of its file when both are rewritten or raw */
  getPackageChangelog: (pkg: PackageBase) => Promise<string>
}): Promise<string | undefined> {
  if (!config.changelog?.rootChangelog) {
    logger.debug('Skipping root changelog generation')
    return undefined
  }

  logger.debug('Generating aggregated root changelog for independent mode')

  const packageChangelogs: string[] = []

  for (const pkg of packages) {
    packageChangelogs.push(await getPackageChangelog(pkg))
  }

  const aggregatedChangelog = aggregateIndependentChangelogs(packageChangelogs)

  if (!aggregatedChangelog) {
    logger.debug('No changelogs to aggregate')
    return undefined
  }

  logger.verbose(`Aggregated root changelog: ${aggregatedChangelog}`)

  const rootPackageRead = readPackageJson(config.cwd)

  if (!rootPackageRead) {
    throw new Error('Failed to read root package.json')
  }

  const changelogPath = writeChangelog({
    config,
    pkg: rootPackageRead,
    changelog: aggregatedChangelog,
    dryRun,
    rootWrites,
  })

  if (dryRun) {
    showPreview({ title: 'Root changelog', content: aggregatedChangelog })
  }
  else {
    logger.debug('Aggregated root changelog generated')
  }

  return changelogPath
}

async function generateSimpleRootChangelog({
  config,
  dryRun,
  force,
  suffix,
  bumpResult,
  rootWrites,
}: {
  config: ResolvedRelizyConfig
  dryRun: boolean
  rootWrites: RootWrites
  force: boolean
  suffix: string | undefined
  bumpResult: BumpResultTruthy | undefined
}): Promise<string | undefined> {
  if (!config.changelog?.rootChangelog) {
    logger.debug('Skipping root changelog generation')
    return undefined
  }

  logger.debug('Generating simple root changelog')

  const rootPackageRead = readPackageJson(config.cwd)

  if (!rootPackageRead) {
    throw new Error('Failed to read root package.json')
  }

  const newVersion = bumpResult?.newVersion || rootPackageRead.version

  const { from, to } = await resolveTags<'changelog'>({
    config,
    step: 'changelog',
    newVersion,
    pkg: rootPackageRead,
  })

  const fromTag = bumpResult?.fromTag || from

  const rootPackage = bumpResult?.rootPackage || await getRootPackage({
    config,
    force,
    suffix,
    changelog: true,
    from: fromTag,
    to,
    dryRun,
  })

  logger.debug(`Generating ${rootPackage.name} changelog (${fromTag}...${to})`)

  const rootChangelog = await generateChangelog({
    pkg: rootPackage,
    config,
    dryRun,
    newVersion,
    transformBody: getAIRewrite({
      config,
      isRoot: true,
      isSelected: isChangelogSelected(config, { isRoot: true }),
      packageName: rootPackage.name,
      packagePath: rootPackage.path,
      project: config.projectName || rootPackage.name,
      version: newVersion,
      previousVersion: extractVersionFromTag(fromTag ?? '') || bumpResult?.oldVersion,
      dryRun,
    }),
  })

  const changelogPath = writeChangelog({
    config,
    changelog: rootChangelog,
    pkg: rootPackage,
    dryRun,
    rootWrites,
  })

  if (dryRun) {
    showPreview({
      title: 'Root changelog',
      meta: [`${fromTag}...${to}`],
      content: rootChangelog,
    })
  }
  else {
    logger.debug('Root changelog generated')
  }

  return changelogPath
}

/**
 * Generate the root and package changelogs of the packages of the config.
 * Returns the paths of the changelogs written, the root one included.
 */
async function generateChangelogs({
  config,
  bumpResult,
  dryRun,
  force,
  suffix,
  rootWrites,
}: {
  config: ResolvedRelizyConfig
  rootWrites: RootWrites
  bumpResult: BumpResultTruthy | undefined
  dryRun: boolean
  force: boolean
  suffix: string | undefined
}): Promise<string[]> {
  const packages = await getPackagesOrBumpedPackages({
    config,
    bumpResult,
    suffix,
    force,
    dryRun,
  })

  // Generated once per package, and twice when the root one and its file differ (`ai.changelog.root` and
  // `packages`): the generate:changelog hook runs once per text
  const changelogs = new Map<string, Promise<string>>()
  const getPackageChangelog = (pkg: PackageBase, isSelected: boolean): Promise<string> => {
    const newVersion = bumpResult?.bumpedPackages?.find(p => p.name === pkg.name)?.newVersion || pkg.newVersion || pkg.version
    const isRewritten = isSelected && isAIChangelogEnabled(config) && isAIRewritingVersion(config, 'changelog', newVersion)
    const key = JSON.stringify([pkg.name, isRewritten])
    if (!changelogs.has(key)) {
      changelogs.set(key, generateChangelog({
        pkg,
        config,
        dryRun,
        newVersion,
        transformBody: getAIRewrite({
          config,
          isSelected,
          packageName: pkg.name,
          packagePath: pkg.path,
          project: pkg.name,
          version: newVersion,
          previousVersion: extractVersionFromTag(config.from || pkg.fromTag || '', pkg.name) || undefined,
          dryRun,
        }),
      }))
    }

    return changelogs.get(key)!
  }

  let rootChangelogPath: string | undefined

  if (config.changelog?.rootChangelog && config.monorepo?.versionMode) {
    rootChangelogPath = config.monorepo.versionMode === 'independent'
      ? await generateIndependentRootChangelog({
          packages,
          config,
          dryRun,
          rootWrites,
          getPackageChangelog: pkg => getPackageChangelog(pkg, isChangelogSelected(config, { isRoot: true })),
        })
      : await generateSimpleRootChangelog({
          config,
          dryRun,
          bumpResult,
          suffix,
          force,
          rootWrites,
        })
  }
  else {
    logger.debug('Skipping root changelog generation')
  }

  logger.debug('Generating package changelogs...')

  logger.debug(`Processing ${packages.length} package(s)`)

  const written = rootChangelogPath
    ? [rootChangelogPath]
    : []

  for await (const pkg of packages) {
    logger.debug(`Processing ${pkg.name}`)

    const changelog = await getPackageChangelog(pkg, isChangelogSelected(config, { isRoot: false, packageName: pkg.name }))

    written.push(writeChangelog({
      config,
      pkg,
      changelog,
      dryRun,
    }))

    if (dryRun) {
      showPreview({ title: `Changelog of ${pkg.name}`, content: changelog })
    }
    else {
      logger.debug(`${pkg.name}: changelog written`)
    }
  }

  return written
}

export function changelog(options: Partial<ChangelogOptions> = {}): Promise<void> {
  // One git cache for the run: the same refs and ranges are read for each package and each step
  return runWithEvents(options.onProgress, () => withGitCache(() => runChangelog(options)))
}

function runChangelog(options: Partial<ChangelogOptions> = {}): Promise<void> {
  return runCommand({
    name: 'changelog',
    label: 'Changelog',
    errorMessage: 'Error generating changelogs!',
    hook: 'changelog',
    options,
    loadConfig: async () => {
      const config = await loadRelizyConfig({
        configFile: options.configName,
        profile: options.profile,
        baseConfig: options.config,
        overrides: {
          from: options.from,
          to: options.to,
          logLevel: options.logLevel,
          safetyCheck: options.safetyCheck,
          monorepo: options.privatePackages !== undefined
            ? { privatePackages: options.privatePackages }
            : undefined,
          changelog: {
            rootChangelog: options.rootChangelog,
            formatCmd: options.formatCmd,
            includeCommitBody: options.includeCommitBody,
            groupByPr: options.groupByPr,
          } satisfies ChangelogConfig,
        },
      })

      applyAIOverride(config, options.ai, { changelog: true })

      return config
    },
    run: async ({ config, dryRun, ui, hookContext }) => {
      logger.debug(`Version mode: ${config.monorepo?.versionMode || 'standalone'}`)

      await executeHook('before:changelog', config, dryRun, hookContext)

      const generatedCount = await ui.step({
        name: 'changelog',
        running: 'Writing the changelogs',
        done: count => count === 0
          ? 'No changelog to write'
          : `${plural(count, 'changelog')} written`,
        data: takeChangelogFiles,
        failedData: takeChangelogFiles,
        run: async () => {
          const versions = getKnownReleaseVersions({ config, bumpResult: options.bumpResult })
          // Before anything is written
          if (config.safetyCheck && usesAIChangelog({
            config,
            ai: options.ai,
            versions,
            groups: options.groups,
          })) {
            await aiSafetyCheck({ config })
          }

          return await writeChangelogs({ config, options, dryRun })
        },
      })

      logger.success(`${dryRun ? '[dry run] ' : ''}Changelog generation completed!`)

      await executeHook('success:changelog', config, dryRun, hookContext)

      ui.complete(generatedCount === 0
        ? { message: 'No changelog to write', nothing: true }
        : { message: `${dryRun ? 'Previewed' : 'Wrote'} ${plural(generatedCount, 'changelog')}` })
    },
  })
}

/**
 * The changelogs of the release, by version group, then formatted: the number
 * of changelogs written
 */
async function writeChangelogs({ config, options, dryRun }: {
  config: ResolvedRelizyConfig
  options: Partial<ChangelogOptions>
  dryRun: boolean
}): Promise<number> {
  logger.start('Start generating changelogs')
  clearChangelogFiles()

  assertVersionGroupsOption({ config, groups: options.groups })
  warnUnknownChangelogPackages(config, options.ai)

  const written: string[] = []

  const rootWrites: RootWrites = []

  try {
    for (const target of getReleaseTargets({
      config,
      bumpResult: options.bumpResult,
      only: options.groups,
      nothing: 'no changelog to generate',
    })) {
      if (target.group) {
        // The --ai/--no-ai option wins over the ai options of the group
        applyAIOverride(target.config, options.ai, { changelog: true })
        logger.debug(`Generating changelogs of version group "${target.group.name}"`)
      }

      written.push(...await generateChangelogs({
        config: target.config,
        bumpResult: target.bumpResult,
        dryRun,
        force: options.force ?? false,
        suffix: options.suffix ?? target.config.bump.suffix,
        rootWrites,
      }))
    }
  }
  finally {
    // Each entry goes to the top of the file: the last one written is the first group
    for (const write of rootWrites.toReversed()) {
      write()
    }
  }

  logger.debug(`Generated ${written.length} changelog(s)`)

  // The root changelog is written by each version group
  await executeFormatCmd({
    config,
    dryRun,
    files: [
      ...new Set(written),
    ],
  })

  return written.length
}
