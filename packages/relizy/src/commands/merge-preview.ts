import type { MergePreviewChecks, MergePreviewContext, MergePreviewPlan, MergePreviewPullRequest, MergePreviewResult, MergePreviewSquash, ReleaseMergePreview, ReleaseReport, ReleaseUi, ResolvedRelizyConfig } from '../core'
import type { MergePreviewConfig, ReleaseOptions } from '../types'
import { logger } from '@maz-ui/node'
import { fetchGitTags, getCurrentGitBranch, getPublishTag, plural, prepareCiRepository, tryGitSync, withGitCache } from '@relizy/core'
import { checkMergePreview, createCommandUi, detectPullRequest, formatMergePreviewMarkdown, getMergePreviewPullRequest, getMergePreviewStatusDescription, getMergePreviewTerminalOutput, getRemotePullRequestName, isFancyUi, isMergeRelease, markErrorReported, MERGE_PREVIEW_MARKER, planMergePreview, postPrCommentWithReason, prepareMergePreviewContext, readRemotePullRequest, resolveMergePreviewSquash, setMergePreviewStatus, writeReleaseReport } from '../core'
import { runWithEvents } from '../core/events'
import { generateBumpChangelogs } from '../core/release-preview'
import { planBumps } from './bump'
import { getReleaseConfig } from './release'

/**
 * The options of `relizy merge-preview`: the options of the release job it
 * previews (they decide the versions, the tags and the dist-tag), and the
 * outputs of the preview
 */
export interface MergePreviewOptions extends Pick<ReleaseOptions, 'type' | 'preid' | 'suffix' | 'from' | 'to' | 'force' | 'publish' | 'commit' | 'gitTag' | 'providerRelease'
  | 'registry' | 'tag' | 'token' | 'publishToken' | 'privatePackages' | 'prNumber' | 'logLevel' | 'configName' | 'profile' | 'config' | 'overrides' | 'onProgress' | 'groups' | 'report' | 'prCommentMode'> {
  /**
   * Override of `mergePreview.comment` for this run. Outside the pipeline of the
   * pull request (`prNumber` from an app or a terminal), nothing is posted
   * unless it is `true`: the preview is only printed and reported
   */
  comment?: boolean
  /**
   * Override of `mergePreview.check` for this run (off by default, `auto`: on GitHub only; outside the pipeline of the pull request, set only when `true`). With `comment: false` too, the preview is
   * only computed: nothing is posted on the pull request. The report is still written where
   * `release.report` says (in GitHub Actions: the outputs and the summary of the job, unless
   * `release.report.github: false`)
   */
  check?: 'auto' | boolean
  /**
   * Override of `mergePreview.commitlint` for this run (off by default): `true` lints
   * the commits of the pull request, as warnings
   */
  commitlint?: 'auto' | boolean
  /**
   * Generate the changelog entries of the release (`mergePreview.changelogs` of the report), without the hooks
   * @default false
   */
  changelog?: boolean
  /**
   * The merge of the pull request does not release (a pull request into
   * `develop` when `main` releases): the comment shows the versions of the
   * next release, with this pull request, instead of the release of the merge
   * @default false
   */
  nextRelease?: boolean
}

/** Thrown when the release of the merge would fail: the job of the merge preview fails */
export class MergePreviewError extends Error {
  override name = 'MergePreviewError'

  /** The report of the preview, with the problems (`report.mergePreview.problems`) */
  report?: ReleaseReport

  constructor(message: string, report?: ReleaseReport) {
    super(message)
    this.report = report
  }
}

function describeProblems(checks: MergePreviewChecks, result: Pick<MergePreviewResult, 'context' | 'nextRelease'>): string {
  const problems = checks.problems.map(problem => `- ${problem.message}`)
  return [`${isMergeRelease(result)
    ? 'The release of the merge'
    : 'The next release'} would fail:`, ...problems].join('\n')
}

/** `Pull request` or `Merge request` */
function getPullRequestLabel(context: MergePreviewContext): string {
  return context.pullRequest.kind === 'merge request'
    ? 'Merge request'
    : 'Pull request'
}

/** The settings of the run: `mergePreview` of the config, with the flags of the CLI */
function getSettings(config: ResolvedRelizyConfig, options: MergePreviewOptions): MergePreviewConfig {
  return {
    ...config.mergePreview,
    ...(options.comment === undefined
      ? {}
      : { comment: options.comment }),
    ...(options.check === undefined
      ? {}
      : { check: options.check }),
    ...(options.commitlint === undefined
      ? {}
      : { commitlint: options.commitlint }),
  }
}

interface ComputedPreview {
  context?: MergePreviewContext
  plan?: MergePreviewPlan
  checks: MergePreviewChecks
  /** Why the pull request of `prNumber` is not commented outside its pipeline */
  notPosted?: string
  /** The pull request of `prNumber`, read from the API outside its pipeline */
  outsideCi?: boolean
}

/** `#7` on GitHub, `!7` on GitLab */
function getPullRequestRef(pullRequest: { provider: string, number?: number }): string {
  return `${pullRequest.provider === 'gitlab'
    ? '!'
    : '#'}${pullRequest.number}`
}

/**
 * The pull request `prNumber` outside its pipeline (an app, a terminal): read
 * from the API of the forge, previewed only when HEAD is its last commit, so
 * the comment never shows the release of another state of the branch
 */
async function readPullRequestOutsideCi({ config, prNumber, ui }: { config: ResolvedRelizyConfig, prNumber: number, ui: ReleaseUi }): Promise<{ pullRequest?: MergePreviewPullRequest, reason?: string }> {
  const name = getRemotePullRequestName(config, prNumber)
  const remote = await ui.step({
    name: 'merge-preview',
    running: `Reading the ${name}`,
    done: result => result.pullRequest
      ? `Read the ${result.pullRequest.kind} ${getPullRequestRef(result.pullRequest)}`
      : `The ${name} not read`,
    failed: result => !result.pullRequest,
    run: () => readRemotePullRequest(config, prNumber),
  })
  if (!remote.pullRequest) {
    return { reason: remote.reason }
  }

  const { pullRequest } = remote
  const head = tryGitSync(['rev-parse', 'HEAD'], { cwd: config.cwd })
  if (pullRequest.headSha && head !== pullRequest.headSha) {
    return {
      reason: `HEAD (${head?.slice(0, 7) ?? 'none'}) is not the last commit of the ${pullRequest.kind} ${getPullRequestRef(pullRequest)} (${pullRequest.headSha.slice(0, 7)}): check out its branch and pull, then run again`,
    }
  }

  return { pullRequest }
}

/**
 * The release of the merge and what would make it fail: an error while
 * computing it is a problem of the preview, not a crash of the job
 */
async function computePreview({ config, options, settings, ui }: {
  config: ResolvedRelizyConfig
  options: MergePreviewOptions
  settings: MergePreviewConfig
  ui: ReleaseUi
}): Promise<ComputedPreview> {
  const computed: ComputedPreview = {
    checks: { problems: [], commitlint: [], warnings: [] },
  }

  try {
    // The CI clone: full history, branch
    prepareCiRepository(config.cwd, { commit: false, logger })
    if (!tryGitSync([
      'rev-parse',
      '--verify',
      '--quiet',
      'HEAD',
    ], { cwd: config.cwd })) {
      throw new Error('The repository has no commit yet: commit first, nothing can be released before')
    }

    let pullRequest = getMergePreviewPullRequest()
    if (!pullRequest && options.prNumber) {
      const outsideCi = await readPullRequestOutsideCi({ config, prNumber: options.prNumber, ui })
      pullRequest = outsideCi.pullRequest
      computed.notPosted = outsideCi.reason
      computed.outsideCi = true
    }

    if (pullRequest) {
      computed.context = await ui.step({
        name: 'merge-preview',
        running: `Merging ${pullRequest.targetBranch}, as the merge will`,
        done: result => result.merged
          ? `Computed on ${pullRequest.targetBranch} + this ${pullRequest.kind}`
          : `Computed without the last commits of ${pullRequest.targetBranch}`,
        run: () => prepareMergePreviewContext({ pullRequest: pullRequest!, cwd: config.cwd }),
      })
    }
    else if (computed.notPosted) {
      logger.warn(`Nothing posted on the ${getRemotePullRequestName(config, options.prNumber!)}: ${computed.notPosted}. Previewing the next release of the current branch`)
    }
    else {
      logger.info('Not a pull request pipeline: previewing the next release of the current branch, without comment nor commit status')
    }

    const { context } = computed
    const squash: MergePreviewSquash = context
      ? await resolveMergePreviewSquash({
          config,
          context,
          option: settings.squash ?? 'auto',
          cwd: config.cwd,
        })
      : { mode: 'commits', reason: 'not a pull request' }

    await fetchGitTags({ cwd: config.cwd, logger })

    const mergeRelease = isMergeRelease({ context, nextRelease: options.nextRelease })
    const subject = mergeRelease ? 'The merge' : 'The next release'
    const plan = await ui.step({
      name: 'merge-preview',
      running: mergeRelease ? 'Computing the release of the merge' : 'Computing the next release',
      done: result => result.outcome.packages.length > 0
        ? `${subject} releases ${plural(result.outcome.packages.length, 'package')}`
        : `${subject} releases nothing`,
      run: () => planMergePreview({
        config,
        context,
        squash,
        planBump: async () => (await planBumps({
          config,
          dryRun: true,
          force: options.force,
          suffix: options.suffix ?? config.bump.suffix,
          canary: config.release.canary === true,
          groups: options.groups,
        })).result,
        ...(options.changelog
          ? {
              planChangelogs: result => generateBumpChangelogs({ config, result, groups: options.groups }),
            }
          : {}),
      }),
    })
    computed.plan = plan

    computed.checks = await ui.step({
      name: 'merge-preview',
      running: 'Checking what would make the release fail',
      done: (result) => {
        if (result.problems.length > 0) {
          return `${plural(result.problems.length, 'problem')} would make the release fail`
        }

        return result.commitlint.length > 0
          ? `Nothing blocks the release, ${plural(result.commitlint.length, 'commit')} not following the commit convention`
          : 'Nothing blocks the release'
      },
      failed: result => result.problems.length > 0,
      run: () => checkMergePreview({
        config,
        plan,
        context,
        commitlint: settings.commitlint ?? false,
      }),
    })
  }
  catch (error) {
    computed.checks.problems.push({
      kind: 'error',
      message: error instanceof Error
        ? error.message
        : String(error),
    })
  }

  return computed
}

/** The comment of the pull request, posted or updated in place, with why it was not */
async function commentPullRequest({ config, context, markdown, prNumber }: { config: ResolvedRelizyConfig, context: MergePreviewContext, markdown: string, prNumber?: number }): Promise<{ posted: boolean, reason?: string }> {
  const pr = await detectPullRequest({ config, prNumber: prNumber ?? context.pullRequest.number })
  if (!pr) {
    logger.warn(`No ${context.pullRequest.kind} found to comment`)
    return { posted: false, reason: `no ${context.pullRequest.kind} found to comment` }
  }

  return postPrCommentWithReason({
    config,
    pr,
    body: markdown,
    marker: MERGE_PREVIEW_MARKER,
  })
}

/** Why the comment is not posted outside the pipeline of the pull request, when it was not asked */
const NOT_ASKED_REASON = 'not asked: outside the pipeline of the pull request, the preview is posted with --comment (comment: true)'

/**
 * Outside the pipeline of the pull request (an app, a terminal), only what the
 * run asks is posted: `comment: true` (`--comment`), `check` (`--check`),
 * never the settings of the config, which are the ones of the CI job
 */
function getAskedSettings(settings: MergePreviewConfig, options: MergePreviewOptions): MergePreviewConfig {
  return {
    ...settings,
    comment: options.comment === true,
    check: options.check ?? false,
  }
}

/**
 * Whether the commit status is set: `auto` on GitHub only, the job of the
 * merge preview already fails the pipeline of GitLab
 */
function shouldSetStatus(settings: MergePreviewConfig, context: MergePreviewContext): boolean {
  const check = settings.check ?? false

  return check === 'auto'
    ? context.pullRequest.provider === 'github'
    : check
}

/** The comment and the commit status of the pull request, as the settings ask */
async function postOnPullRequest({ config, context, result, settings, prNumber, ui }: {
  config: ResolvedRelizyConfig
  context: MergePreviewContext
  result: MergePreviewResult
  settings: MergePreviewConfig
  prNumber?: number
  ui: ReleaseUi
}): Promise<ReleaseMergePreview['posted']> {
  const failed = result.checks.problems.length > 0
  const posted: ReleaseMergePreview['posted'] = { comment: false, status: false }

  if (settings.comment) {
    const label = getPullRequestLabel(context)
    const comment = await ui.step({
      name: 'merge-preview',
      running: `Commenting the ${context.pullRequest.kind}`,
      done: comment => comment.posted
        ? `${label} commented`
        : `${label} not commented${comment.reason
          ? `: ${comment.reason}`
          : ''}`,
      failed: comment => !comment.posted,
      run: () => commentPullRequest({
        config,
        context,
        markdown: formatMergePreviewMarkdown(result, config),
        prNumber,
      }),
    })
    posted.comment = comment.posted
    if (comment.reason) {
      posted.reason = comment.reason
      if (!isFancyUi()) {
        logger.warn(`${label} not commented: ${comment.reason}`)
      }
    }
  }

  if (shouldSetStatus(settings, context)) {
    posted.status = await ui.step({
      name: 'merge-preview',
      running: 'Setting the commit status',
      done: set => set
        ? `Commit status ${failed ? 'failed' : 'success'}`
        : 'Commit status not set',
      failed: set => !set,
      run: () => setMergePreviewStatus({
        config,
        context,
        failed,
        description: getMergePreviewStatusDescription(result),
      }),
    })
  }

  return posted
}

function getReportStatus(result: MergePreviewResult): ReleaseReport['status'] {
  if (result.checks.problems.length > 0) {
    return 'failed'
  }

  return result.plan?.outcome.bumpResult.bumped ? 'released' : 'nothing'
}

/** The report of the run: nothing released, the merge preview in the summary of the CI job */
function getReport(result: MergePreviewResult, config: ResolvedRelizyConfig, posted: ReleaseMergePreview['posted']): ReleaseReport {
  const { context, plan, checks } = result

  return {
    status: getReportStatus(result),
    released: false,
    dryRun: true,
    // The release previewed is a canary one (`release.canary` of a profile)
    canary: config.release.canary === true,
    release: plan?.outcome.overview,
    version: plan?.outcome.overview?.groups.find(group => group.versionMode !== 'independent')?.version,
    tags: [],
    steps: [],
    mergePreview: {
      pullRequest: context?.pullRequest.number,
      squash: plan?.squash.mode,
      problems: checks.problems,
      commitlint: checks.commitlint,
      warnings: checks.warnings,
      markdown: formatMergePreviewMarkdown(result, config),
      ...(context
        ? {
            pullRequestDetails: {
              ...context.pullRequest,
              merged: context.merged,
              ...(context.warning
                ? { warning: context.warning }
                : {}),
            },
          }
        : {}),
      branch: result.branch,
      packages: plan?.outcome.packages ?? [],
      ...(plan?.squashOutcome
        ? { squashPackages: plan.squashOutcome.packages }
        : {}),
      publish: result.publish,
      ...(plan?.outcome.changelogs
        ? { changelogs: plan.outcome.changelogs }
        : {}),
      posted,
    },
    ...(checks.problems.length > 0
      ? {
          error: describeProblems(checks, result),
        }
      : {}),
  }
}

function getOutcomeMessage(result: MergePreviewResult): string {
  if (result.checks.problems.length > 0) {
    return 'The release would fail'
  }
  if (result.plan?.outcome.packages.length) {
    return 'Merge preview ready'
  }

  return `${isMergeRelease(result)
    ? 'The merge'
    : 'The next release'} releases nothing`
}

/**
 * `relizy merge-preview`: what the merge of the pull request of the CI job
 * releases, computed as the release of the merge will run (with the options of
 * the release job), without writing, committing, tagging, pushing nor
 * publishing anything, and without the hooks. Posted as a comment and a commit
 * status of the pull request, printed in the terminal and the summary of the
 * CI job. Throws a `MergePreviewError` when the release of the merge would fail.
 */
export function mergePreview(options: MergePreviewOptions = {}): Promise<ReleaseReport> {
  // One git cache for the run, as a release
  return runWithEvents(options.onProgress, () => withGitCache(() => runMergePreview(options)))
}

/** The branch of the preview, also in a repository without commit (`git rev-parse` fails there) */
function getBranch(cwd: string): string {
  try {
    return getCurrentGitBranch(cwd)
  }
  catch {
    return tryGitSync(['symbolic-ref', '--short', 'HEAD'], { cwd }) ?? 'HEAD'
  }
}

async function runMergePreview(options: MergePreviewOptions): Promise<ReleaseReport> {
  const config = await getReleaseConfig(options)
  const ui = createCommandUi({
    command: 'merge-preview',
    title: 'relizy merge-preview',
    // Not a dry run: nothing is written in the repository, but the comment and the commit status are posted
    dryRun: false,
    logLevel: config.logLevel,
    cwd: config.cwd,
  })

  try {
    return await previewMerge({ config, options, ui })
  }
  catch (error) {
    // The problems of the preview are already shown, an unexpected error is shown here
    if (!(error instanceof MergePreviewError)) {
      ui.fail(error, 'Merge preview')
    }
    throw error
  }
}

async function previewMerge({ config, options, ui }: { config: ResolvedRelizyConfig, options: MergePreviewOptions, ui: ReleaseUi }): Promise<ReleaseReport> {
  const settings = getSettings(config, options)
  const { context, plan, checks, notPosted, outsideCi } = await computePreview({ config, options, settings, ui })

  const outcome = plan?.outcome
  const version = outcome?.bumpResult.bumped
    ? outcome.bumpResult.newVersion ?? outcome.packages[0]?.newVersion ?? ''
    : ''
  const result: MergePreviewResult = {
    context,
    plan,
    checks,
    publish: {
      enabled: Boolean(config.release.publish),
      distTag: getPublishTag(version, config.publish.tag),
    },
    branch: context?.pullRequest.targetBranch ?? getBranch(config.cwd),
    nextRelease: options.nextRelease,
  }

  const asked = outsideCi
    ? getAskedSettings(settings, options)
    : settings
  const posted = context
    ? await postOnPullRequest({
        config,
        context,
        result,
        settings: asked,
        prNumber: options.prNumber,
        ui,
      })
    : {
        comment: false,
        status: false,
        ...(notPosted
          ? { reason: notPosted }
          : {}),
      }

  if (context && outsideCi && !asked.comment && !posted.status && !posted.reason) {
    posted.reason = NOT_ASKED_REASON
  }

  const report = getReport(result, config, posted)
  writeReleaseReport({ config, report })

  const failed = checks.problems.length > 0
  ui.complete({
    message: getOutcomeMessage(result),
    nothing: !failed && !outcome?.packages.length,
    failed,
    ...getMergePreviewTerminalOutput(result),
  })

  if (failed) {
    const error = new MergePreviewError(describeProblems(checks, result), report)
    // Already shown by the output of the command
    markErrorReported(error)
    throw error
  }

  return report
}
