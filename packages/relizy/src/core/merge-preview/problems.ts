import type { PackageBase } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { MergePreviewContext } from './context'
import type { MergePreviewOutcome, MergePreviewPlan } from './plan'
import { logger } from '@maz-ui/node'
import { getCommitsInRange, getWorkspacePackages, isNpmjsRegistry, listStagedVersions, mapWithConcurrency, parseGitCommit, tryGit } from '@relizy/core'
import { getApprovalBlocker } from '../approve'
import { getTitleMode, hasRelizyCommitMsgHook, lintCommitMessage } from '../commitlint'
import { isSetInUserConfig } from '../config'
import { getReleaseTagNames } from '../git'
import { getNpmRegistry, resolveRegistryTargetsForPackage, resolveRegistryTargetsForPackages } from '../npm-registry'
import { isVersionPublished } from '../npm-versions'

/**
 * What would make the release of the merge fail, or release a broken result.
 * A major bump or nothing to release are normal outcomes, not problems. A
 * `commitlint` one is a commit failing the commitlint of the project, apart
 * (`MergePreviewChecks.commitlint`): it does not fail the release.
 */
export interface MergePreviewProblem {
  kind: 'version-taken' | 'tag-taken' | 'squash-title' | 'commitlint' | 'error'
  message: string
  /**
   * What the merge does with a `commitlint` commit: `kept` lands on the
   * target branch, `squash` only lands with a squash merge (the squash commit
   * when the merge method is left open), `dropped` does not land (a commit of
   * a squash merge)
   */
  merge?: 'kept' | 'squash' | 'dropped'
}

export interface MergePreviewChecks {
  problems: MergePreviewProblem[]
  /**
   * The commits failing the commitlint of the project: the release does not
   * lint them, they never fail the check
   */
  commitlint: MergePreviewProblem[]
  /** What could not be checked (registry or remote unreachable), or computed as is */
  warnings: string[]
}

/** The squash merge is possible: forced, detected, or the merge method is unknown */
function canSquash(plan: MergePreviewPlan): boolean {
  return plan.squash.mode !== 'commits' && Boolean(plan.squash.squash)
}

/** The outcomes of the plan: the release of the merge, and the one of a squash merge when it differs */
function getOutcomes(plan: MergePreviewPlan): MergePreviewOutcome[] {
  return plan.squashOutcome
    ? [plan.outcome, plan.squashOutcome]
    : [plan.outcome]
}

/** The registry is asked about several packages at the same time */
const VERSION_CHECKS_CONCURRENCY = 8

async function checkPublishedVersions(config: ResolvedRelizyConfig, outcome: MergePreviewOutcome, checks: MergePreviewChecks): Promise<void> {
  if (!config.release.publish || !outcome.bumpResult.bumped) {
    return
  }

  const packages = outcome.bumpResult.bumpedPackages.filter(pkg => !pkg.private && pkg.newVersion)
  const queries = packages.flatMap((pkg) => {
    const registryTargets = resolveRegistryTargetsForPackage(pkg, config)
    return registryTargets.map(registryTarget => ({ pkg, registryTarget, isSeveral: registryTargets.length > 1 }))
  })
  const results = await mapWithConcurrency(queries, VERSION_CHECKS_CONCURRENCY, ({ pkg, registryTarget }) => isVersionPublished({
    pkg,
    version: pkg.newVersion!,
    config,
    packageManager: config.publish.packageManager,
    registryTarget,
    preferHttp: true,
  }))

  for (const [index, { pkg, registryTarget, isSeveral }] of queries.entries()) {
    const published = results[index]
    const version = pkg.newVersion!
    // The registry is only named when the package is published to several ones, as the publish does
    const registry = isSeveral
      ? ` (${registryTarget.name ?? registryTarget.registry ?? 'default'})`
      : ''
    if (published) {
      checks.problems.push({ kind: 'version-taken', message: `${pkg.name}@${version} is already published${registry}: the publish would fail. Check the versions in the package.json files, they are behind the latest release` })
    }
    else if (published === null) {
      checks.warnings.push(`Could not check whether ${pkg.name}@${version} is already published${registry}`)
    }
  }

  await checkStagedVersions(config, packages, checks)
}

/**
 * A planned version already staged takes its number too (staged and published
 * versions share one index): for a project that stages, outside a CI and
 * trusted publishing, where the npm login of the person can read the staging
 * area. Never fails the preview.
 */
async function checkStagedVersions(config: ResolvedRelizyConfig, packages: PackageBase[], checks: MergePreviewChecks): Promise<void> {
  if (packages.length === 0 || !config.publish.staged || getApprovalBlocker()) {
    return
  }

  const registries = [
    ...new Set(resolveRegistryTargetsForPackages(packages, config).map(target => target.registry || getNpmRegistry(config.cwd)).filter(isNpmjsRegistry)),
  ]
  for (const registry of registries) {
    try {
      const staged = await listStagedVersions({
        cwd: config.cwd,
        registry,
        packageNames: packages.map(pkg => pkg.name),
        timeoutMs: config.publish.safetyCheckTimeout ?? 15000,
        logger,
      })
      for (const pkg of packages) {
        const entry = staged.find(candidate => candidate.name === pkg.name && candidate.version === pkg.newVersion)
        if (entry) {
          checks.problems.push({ kind: 'version-taken', message: `${pkg.name}@${pkg.newVersion} is already staged (stage ${entry.stageId}), awaiting approval: the publish would fail. Approve it with "relizy stage approve ${pkg.name}" or reject it with "relizy stage reject ${pkg.name}"` })
        }
      }
    }
    catch (error) {
      logger.debug(`Staged versions not readable for the merge preview: ${error instanceof Error
        ? error.message
        : String(error)}`)
    }
  }
}

async function checkRemoteTags(config: ResolvedRelizyConfig, outcome: MergePreviewOutcome, checks: MergePreviewChecks): Promise<void> {
  if (!config.release.commit || !outcome.bumpResult.bumped) {
    return
  }

  const { bumpedPackages, newVersion, groups } = outcome.bumpResult
  const tags = getReleaseTagNames({
    config,
    bumpedPackages,
    newVersion,
    groups,
  })
  if (tags.length === 0) {
    return
  }

  const output = await tryGit([
    'ls-remote',
    '--tags',
    'origin',
    ...tags.map(tag => `refs/tags/${tag}`),
  ], { cwd: config.cwd })
  if (output === undefined) {
    checks.warnings.push('Could not check the tags of the remote')
    return
  }

  const remoteTags = new Set(output.split('\n').map(line => line.split('\t')[1]?.replace(/^refs\/tags\//, '').replace(/\^\{\}$/, '')).filter(Boolean))
  for (const tag of tags.filter(tag => remoteTags.has(tag))) {
    checks.problems.push({ kind: 'tag-taken', message: `The tag ${tag} already exists on the remote: the release would fail. Check the versions in the package.json files, they are behind the latest release` })
  }
}

/**
 * A problem of the squash merge only: it fails the check when the merge
 * squashes for sure, it is a warning when the merge method is left open (a
 * merge commit or a rebase does not have it)
 */
function reportSquashProblem(plan: MergePreviewPlan, checks: MergePreviewChecks, problem: MergePreviewProblem): void {
  if (plan.squash.mode === 'squash') {
    checks.problems.push(problem)
    return
  }

  checks.warnings.push(`If you squash merge: ${problem.message}`)
}

function checkSquashTitle(plan: MergePreviewPlan, context: MergePreviewContext, checks: MergePreviewChecks): void {
  const commit = plan.squash.squash?.commit
  if (!canSquash(plan) || !commit || parseGitCommit(commit, {})) {
    return
  }

  reportSquashProblem(plan, checks, {
    kind: 'squash-title',
    message: `the squash commit "${commit.message}" is not a Conventional Commit, the release would ignore the changes of the ${context.pullRequest.kind}. Write its title as "type(scope): subject"`,
  })
}

/**
 * Lint the commits of the pull request, and the commit of its squash merge,
 * with the commitlint of relizy: when `mergePreview.commitlint` is
 * true, or `auto` and the project uses it (a `commitlint` option in its
 * config, or a commit-msg hook running `relizy commitlint`). As
 * `relizy commitlint`, the squash commit is not linted with
 * `commitlint.title: 'off'`, nor when it takes the message of the only commit
 * (linted itself), and the commits a squash merge drops are marked.
 */
async function checkCommitlint({ config, plan, context, option, checks }: {
  config: ResolvedRelizyConfig
  plan: MergePreviewPlan
  context: MergePreviewContext
  option: 'auto' | boolean
  checks: MergePreviewChecks
}): Promise<void> {
  const enabled = option === 'auto'
    ? isSetInUserConfig(config, 'commitlint') || hasRelizyCommitMsgHook(config.cwd)
    : option
  if (!enabled) {
    return
  }

  const packages = getWorkspacePackages(config)
  const commits = getCommitsInRange({ from: context.targetSha, to: context.headSha, cwd: config.cwd })
  const squash = canSquash(plan) && !plan.squash.titleFromCommit && getTitleMode(config.commitlint?.title) !== 'off'
    ? plan.squash.squash
    : undefined
  const dropped = plan.squash.mode === 'squash' && !plan.squash.titleFromCommit
  const entries = [
    ...(squash
      ? [
          {
            label: 'the squash commit',
            squash: true,
            message: squash.commit.message,
            files: [
              ...new Set(commits.flatMap(commit => commit.files)),
            ],
            hash: undefined,
          },
        ]
      : []),
    ...commits.map(commit => ({
      label: commit.hash.slice(0, 7),
      squash: false,
      message: commit.message,
      files: commit.files,
      hash: commit.hash,
    })),
  ]

  for (const entry of entries) {
    const result = await lintCommitMessage(entry.message, {
      config,
      packages,
      files: entry.files,
      hash: entry.hash,
      suggest: false,
    })
    const errors = result.problems.filter(problem => problem.severity === 'error')
    if (errors.length > 0) {
      // A merge commit or a rebase does not create the squash commit, a squash merge drops the commits
      let merge: NonNullable<MergePreviewProblem['merge']> = 'kept'
      if (entry.squash && plan.squash.mode !== 'squash') {
        merge = 'squash'
      }
      else if (!entry.squash && dropped) {
        merge = 'dropped'
      }
      const prefix = merge === 'squash'
        ? 'If you squash merge: '
        : ''
      checks.commitlint.push({
        kind: 'commitlint',
        message: `${prefix}${entry.label} "${entry.message.split('\n')[0]}": ${errors.map(problem => problem.message).join('; ')}`,
        merge,
      })
    }
  }
}

/**
 * Check the release of the merge for what would make it fail: a version or a
 * tag already taken, a squash commit that is not a Conventional Commit. The
 * commitlint of the project is apart: the release does not run it
 */
export async function checkMergePreview({ config, plan, context, commitlint }: {
  config: ResolvedRelizyConfig
  plan: MergePreviewPlan
  /** The pull request and its merge, none outside a pull request pipeline: its commits are not linted */
  context?: MergePreviewContext
  commitlint: 'auto' | boolean
}): Promise<MergePreviewChecks> {
  const checks: MergePreviewChecks = {
    problems: [],
    commitlint: [],
    warnings: context?.warning
      ? [context.warning]
      : [],
  }

  for (const outcome of getOutcomes(plan)) {
    await Promise.all([
      checkPublishedVersions(config, outcome, checks),
      checkRemoteTags(config, outcome, checks),
    ])
  }
  if (context) {
    checkSquashTitle(plan, context, checks)
    await checkCommitlint({
      config,
      plan,
      context,
      option: commitlint,
      checks,
    })
  }

  // The same version or tag found by both outcomes is one problem
  checks.problems = checks.problems.filter((problem, index) => checks.problems.findIndex(other => other.message === problem.message) === index)
  checks.warnings = [
    ...new Set(checks.warnings),
  ]

  return checks
}
