import type { PublishAuthMode, StagedVersion } from '@relizy/core'
import type { ReleaseReportConfig, SyncResult } from '../types'
import type { ResolvedRelizyConfig } from './config'
import type { MergePreviewPackage, MergePreviewProblem, MergePreviewPullRequest, MergePreviewSquashMode } from './merge-preview'
import type { ReleaseOverview } from './release-overview'
import type { PreviewChangelog } from './release-preview'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { formatDuration, formatUtcDate, getStagedApprovalUrl, plural } from '@relizy/core'
import { formatCommentCredit } from './credit'
import { describeAIUsage } from './progress'
import { getReleaseLines } from './release-overview'

export type ReleaseStepName = 'changelog' | 'releaseNotes' | 'publish' | 'commit' | 'push' | 'sync' | 'providerRelease' | 'approve' | 'social' | 'prComment'

export interface ReleaseStepReport {
  name: ReleaseStepName
  /**
   * `skipped` when the step is disabled (`release.<step>: false`, `--no-<step>`),
   * or did nothing (every social post skipped, then `detail` says why)
   */
  status: 'done' | 'skipped' | 'failed'
  /**
   * What the step did, or why it failed
   */
  detail?: string
  /**
   * What the step created: the provider releases, the npm pages, the tweet, the pull request
   */
  links?: { label: string, url: string }[]
}

/**
 * What the release contains
 */
export interface ReleaseContent {
  commits: number
  features: number
  fixes: number
  breaking: number
  contributors: number
}

export interface ReleaseGit {
  branch: string
  /**
   * Short hash of the release commit (not in dry-run)
   */
  commit?: string
  /**
   * Where the release is pushed: `origin/main`
   */
  remote?: string
}

export interface ReleasePublish {
  /**
   * Dist-tags of the published versions: `latest`
   */
  tags: string[]
  /**
   * Hosts of the registries: `registry.npmjs.org`
   */
  registries: string[]
  /**
   * Command installing the published versions, up to 3 packages: the installable ones only, never a version still staged
   */
  install?: string
  /**
   * The versions staged by the run (`publish.staged`), `approved` once the approval step approved them. Absent when nothing was staged
   */
  staged?: StagedVersion[]
  /**
   * How the publish authenticated (`oidc`, `token`, `npmrc`), only when the run staged a version
   */
  auth?: PublishAuthMode
}

export interface ReleaseAI {
  provider: string
  rewrites: number
  /**
   * Not called (dry run without `--ai-preview`)
   */
  simulated: boolean
  durationMs: number
  /**
   * Sums of the calls, when their provider gives them
   */
  inputTokens?: number
  outputTokens?: number
  costUsd?: number
}

/**
 * The outcome of `relizy release`, rendered in the terminal, in the outputs
 * and the summary of GitHub Actions, and in the files of `release.report`.
 */
export interface ReleaseReport {
  /**
   * `released`: the packages were released, `nothing`: no commit triggers a
   * bump, `failed`: the release stopped on an error
   */
  status: 'released' | 'nothing' | 'failed'
  /**
   * True when the release happened: never in dry-run
   */
  released: boolean
  dryRun: boolean
  canary: boolean
  /**
   * The packages and versions of the release, by version group
   */
  release?: ReleaseOverview
  /**
   * The repository version (`unified`/`selective`)
   */
  version?: string
  tags: string[]
  /**
   * The steps run after the bump, in order
   */
  steps: ReleaseStepReport[]
  content?: ReleaseContent
  git?: ReleaseGit
  publish?: ReleasePublish
  ai?: ReleaseAI
  /**
   * The branches the released branch was merged into (`sync.rules`, `--sync`)
   */
  sync?: SyncResult
  /**
   * The merge preview of `relizy merge-preview`: what the merge of the pull request releases
   */
  mergePreview?: ReleaseMergePreview
  error?: string
  /**
   * The step where the release stopped: `Publish`
   */
  failedStep?: string
}

export interface ReleaseMergePreview {
  /**
   * Number of the pull/merge request, none outside a pull request pipeline. The same as
   * `pullRequestDetails.number`, which also has its branches, its kind and how the merge was computed
   */
  pullRequest?: number
  /**
   * How the merge was computed: `squash`, `commits`, or `both` when the merge method is unknown
   */
  squash?: MergePreviewSquashMode
  /**
   * What would make the release of the merge fail
   */
  problems: MergePreviewProblem[]
  /**
   * The commits of the pull request (and its squash commit) failing the commitlint of the project:
   * warnings, the release does not lint the commits
   */
  commitlint: MergePreviewProblem[]
  warnings: string[]
  /**
   * The comment of the pull request and the summary of the CI job
   */
  markdown: string
  /**
   * The pull/merge request detected from the CI job (its `number` is `pullRequest`), and how the
   * merge was computed. None outside a pull request pipeline
   */
  pullRequestDetails?: MergePreviewPullRequest & {
    /** HEAD holds the target branch: the preview is the release of the merge */
    merged: boolean
    /** Why HEAD does not hold the target branch */
    warning?: string
  }
  /**
   * Branch the release runs on: the target branch, the current one outside a pull request
   */
  branch: string
  /**
   * The released packages, with their versions, their reason and their commits (from the pull request or the target branch)
   */
  packages: MergePreviewPackage[]
  /**
   * The packages a squash merge would release, when the merge method is unknown and the squash releases other versions
   */
  squashPackages?: MergePreviewPackage[]
  /**
   * The release publishes the packages, with this dist-tag
   */
  publish: { enabled: boolean, distTag: string }
  /**
   * The changelog entries of the release, with the `changelog` option
   */
  changelogs?: PreviewChangelog[]
  /**
   * The pull request was commented (`comment`), and its commit status set (`check`).
   * `reason`: why the pull request asked was not commented (no token, forge unknown,
   * not found, HEAD not its last commit outside its pipeline, refused by the API)
   */
  posted: { comment: boolean, status: boolean, reason?: string }
}

const STEP_LABELS: Record<ReleaseStepName, string> = {
  changelog: 'Changelog',
  releaseNotes: 'Release notes',
  publish: 'Publish',
  commit: 'Commit and tags',
  push: 'Push',
  sync: 'Branch sync',
  providerRelease: 'Provider release',
  approve: 'Approval',
  social: 'Social media',
  prComment: 'PR comment',
}

const STATUS_ICONS: Record<Exclude<ReleaseStepReport['status'], 'skipped'>, string> = {
  done: '✅',
  // A failed step does not stop the release (social posts, provider release)
  failed: '⚠️',
}

/** The steps whose effect stays after a failed release: the rest is rolled back or not done */
const LASTING_STEPS = new Set<ReleaseStepName>([
  'publish',
  'push',
  'sync',
  'providerRelease',
  'approve',
  'social',
])

/** Beyond them, the error of a failed release is cut in the markdown: the log of the job has it */
const ERROR_MAX_LINES = 20

/** Beyond it, the summary counts the versions instead of listing them: the tables list them */
const RELEASE_NAME_MAX_VERSIONS = 2

/**
 * A version line per group: `Version (ADS)` with its version, or the
 * packages of an `independent` group, counted beyond 2 (the table of the group lists them)
 */
function getVersionEntries(report: ReleaseReport): ReleaseSummaryEntry[] {
  const groups = report.release?.groups ?? []

  return groups.map((group) => {
    const label = groups.length > 1 || group.name
      ? `Version (${group.title})`
      : 'Version'

    if (group.version) {
      return { label, value: group.version, code: true }
    }

    return group.packages.length > RELEASE_NAME_MAX_VERSIONS
      ? {
          label,
          value: plural(group.packages.length, 'package'),
        }
      : {
          label,
          value: group.packages.map(pkg => `${pkg.name}@${pkg.newVersion}`).join(', '),
          code: true,
        }
  })
}

function getHeadline(report: ReleaseReport): string {
  const dryRun = report.dryRun ? ' (dry run)' : ''

  if (report.status === 'failed') {
    return `Release failed${dryRun}`
  }

  return report.status === 'nothing'
    ? `Nothing to release${dryRun}`
    : `Release completed${dryRun}`
}

export interface ReleaseSummaryEntry {
  label: string
  value: string
  /** A value shown as code: versions, tags, install command */
  code?: boolean
  status?: ReleaseStepReport['status']
  links?: { label: string, url: string }[]
}

/**
 * What the release contains, in words: `6 features · 9 fixes · 3 breaking · 2 contributors`,
 * else its commits
 */
export function describeReleaseContent(content: ReleaseContent): string {
  const changes = content.features + content.fixes + content.breaking

  return [
    changes
      ? ''
      : plural(content.commits, 'commit'),
    content.features
      ? plural(content.features, 'feature')
      : '',
    content.fixes
      ? plural(content.fixes, 'fix', 'fixes')
      : '',
    content.breaking
      ? `${content.breaking} breaking`
      : '',
    content.contributors
      ? plural(content.contributors, 'contributor')
      : '',
  ].filter(Boolean).join(' · ')
}

/**
 * The AI of the release, in words: `2 rewrites by claude-code in 31.2s · 12.4k tokens · $0.042`
 */
export function describeReleaseAI(ai: ReleaseAI): string {
  if (ai.simulated) {
    return `${plural(ai.rewrites, 'rewrite')} simulated (${ai.provider})`
  }

  return [
    `${plural(ai.rewrites, 'rewrite')} by ${ai.provider} in ${formatDuration(ai.durationMs)}`,
    ...describeAIUsage(ai),
  ].join(' · ')
}

/**
 * What a step did, with what the release knows of it
 */
function describeStep(step: ReleaseStepReport, report: ReleaseReport): string {
  if (step.status === 'skipped') {
    return step.detail
      ? `skipped (${step.detail})`
      : 'skipped'
  }

  if (step.status === 'done' && step.name === 'publish' && report.publish) {
    return [
      step.detail,
      ...report.publish.tags,
      ...report.publish.registries,
    ].filter(Boolean).join(' · ')
  }

  if (step.status === 'done' && step.name === 'commit' && report.git?.commit) {
    return [report.git.commit, step.detail].filter(Boolean).join(' · ')
  }

  if (step.status === 'done' && step.name === 'push' && report.git) {
    return report.git.remote
      ? `${report.git.branch} → ${report.git.remote}`
      : report.git.branch
  }

  return step.detail ?? (step.status === 'done'
    ? 'done'
    : 'failed')
}

function getStepEntry(step: ReleaseStepReport, report: ReleaseReport): ReleaseSummaryEntry {
  return {
    label: STEP_LABELS[step.name],
    value: describeStep(step, report),
    status: step.status,
    ...(step.links?.length
      ? { links: step.links }
      : {}),
  }
}

/**
 * The tags of a release: `v2.0.0, @scope/nav@1.3.0`, or their count beyond 2
 */
export function describeTags(tags: string[]): string {
  return tags.length > RELEASE_NAME_MAX_VERSIONS
    ? plural(tags.length, 'tag')
    : tags.join(', ')
}

/**
 * The report as label and value pairs: the versions and what the release
 * contains, then each step with what it created, then the AI and the install.
 * Without `versions`, the versions and the tags are left out: the tables of
 * the packages give them (markdown).
 */
export function getReleaseSummary(report: ReleaseReport, { versions = true }: { versions?: boolean } = {}): ReleaseSummaryEntry[] {
  const entries: ReleaseSummaryEntry[] = report.status === 'nothing' || !versions
    ? []
    : getVersionEntries(report)

  if (versions && report.tags.length > 0) {
    entries.push({
      label: report.tags.length === 1
        ? 'Tag'
        : 'Tags',
      value: describeTags(report.tags),
      code: report.tags.length <= RELEASE_NAME_MAX_VERSIONS,
    })
  }

  // A forced release without commit has nothing to tell
  if (report.content?.commits) {
    entries.push({
      label: 'Content',
      value: describeReleaseContent(report.content),
    })
  }

  entries.push(...report.steps.map(step => getStepEntry(step, report)))

  if (report.ai) {
    entries.push({
      label: 'AI',
      value: describeReleaseAI(report.ai),
    })
  }

  if (report.publish?.install) {
    entries.push({ label: 'Install', value: report.publish.install, code: true })
  }

  const awaiting = getAwaitingApproval(report)
  if (awaiting) {
    entries.push({ label: 'Awaiting approval', value: awaiting })
  }

  return entries
}

/** The staged versions not approved yet, with how to approve them, `undefined` when none */
export function getAwaitingApproval(report: ReleaseReport): string | undefined {
  const pending = (report.publish?.staged ?? []).filter(version => !version.approved)
  if (pending.length === 0) {
    return undefined
  }

  const url = getStagedApprovalUrl({ registry: pending[0]!.registry })
  const versions = pending.length <= RELEASE_NAME_MAX_VERSIONS + 1
    ? pending.map(version => `${version.name}@${version.version}`).join(', ')
    : plural(pending.length, 'version')
  return `${versions}, not installable until approved: relizy stage approve --all${url
    ? `, or ${url}`
    : ''}`
}

function describeStepText(step: ReleaseStepReport): string {
  if (step.status === 'skipped') {
    return step.detail
      ? `Skipped (${step.detail})`
      : 'Skipped'
  }

  return step.detail ?? (step.status === 'done'
    ? 'Done'
    : 'Failed')
}

/**
 * The report as plain text, for the terminal
 */
export function formatReleaseReportText(report: ReleaseReport): string {
  const lines = [
    getHeadline(report),
    '',
  ]

  if (report.error) {
    lines.push(`Error: ${report.error}`)
  }

  if (report.status !== 'nothing') {
    lines.push(...getVersionEntries(report).map(({ label, value }) => `${label}: ${value}`))
  }

  if (report.status === 'released' || report.tags.length > 0) {
    lines.push(`Tag(s): ${report.tags.length > 0
      ? report.tags.join(', ')
      : 'None'}`)
  }

  lines.push(...report.steps.map(step => `${STEP_LABELS[step.name]}: ${describeStepText(step)}`))

  const awaiting = getAwaitingApproval(report)
  if (awaiting) {
    lines.push(`Awaiting approval: ${awaiting}`)
  }

  return lines.join('\n').trim()
}

function formatMarkdownLink({ label, url }: { label: string, url: string }): string {
  return `[${label}](${url})`
}

/**
 * The released versions: `relizy 2.0.0, @scope/nav 1.3.0`, or the count of the
 * released packages beyond 2 versions (`13 packages of acme`, a version can ship
 * several packages): the tables of the summary list them
 */
export function getReleaseName(report: ReleaseReport): string {
  return formatReleaseName(report, version => version)
}

function formatReleaseName(report: ReleaseReport, formatVersion: (version: string) => string): string {
  const release = report.release ?? { projectName: '', groups: [] }
  const lines = getReleaseLines(release)

  if (lines.length > RELEASE_NAME_MAX_VERSIONS) {
    const packages = new Set(release.groups.flatMap(group => group.packages.map(pkg => pkg.name))).size || lines.length

    return release.projectName
      ? `${plural(packages, 'package')} of ${release.projectName}`
      : plural(packages, 'package')
  }

  return lines.map(line => `${line.name} ${formatVersion(line.version)}`).join(', ')
}

/**
 * The release name of the markdown, its versions as code: GitLab would turn the
 * sha of a canary (`1.3.0-0.canary-a3f4b2c`) into a link to the commit, with its own short sha
 */
function getMarkdownReleaseName(report: ReleaseReport): string {
  return formatReleaseName(report, version => `\`${version}\``)
}

function getMarkdownHeadline(report: ReleaseReport): string[] {
  if (report.status === 'failed') {
    const step = report.failedStep
      ? ` at the ${report.failedStep} step`
      : ''
    const lines = report.error?.trim().split('\n') ?? []
    const error = lines.length > ERROR_MAX_LINES
      ? [
          ...lines.slice(0, ERROR_MAX_LINES),
          `... ${plural(lines.length - ERROR_MAX_LINES, 'more line')} in the log`,
        ]
      : lines

    return [
      `## ❌ Release failed${step}${report.dryRun ? ' (dry run)' : ''}`,
      '',
      ...(error.length > 0
        ? ['```text', ...error, '```', '']
        : []),
    ]
  }

  if (report.status === 'nothing') {
    return [
      '## ℹ️ Nothing to release',
      '',
      'No commit since the last release triggers a new version.',
      '',
    ]
  }

  return report.dryRun
    ? [
        `## 🧪 Dry run: ${getMarkdownReleaseName(report)}`,
        '',
        'Nothing was written nor published.',
        '',
      ]
    : [`## 🚀 Released ${getMarkdownReleaseName(report)}`, '']
}

/**
 * The packages of the release and their versions, by group
 */
function getMarkdownPackages(report: ReleaseReport): string[] {
  const groups = report.status === 'nothing'
    ? []
    : report.release?.groups ?? []

  return groups.flatMap((group) => {
    const version = group.version
      ? ` \`${group.version}\``
      : ''
    const title = groups.length > 1 || group.name
      ? [`### ${group.title}${version} (${group.versionMode})`, '']
      : ['### Packages', '']

    return [
      ...title,
      '| Package | Version |',
      '| --- | --- |',
      ...group.packages.map(pkg => pkg.oldVersion === pkg.newVersion
        ? `| \`${pkg.name}\` | \`${pkg.newVersion}\` |`
        : `| \`${pkg.name}\` | \`${pkg.oldVersion}\` → \`${pkg.newVersion}\` |`),
      '',
    ]
  })
}

/**
 * The report as markdown, as the summary of the terminal: for the summary of
 * a GitHub Actions run, the comment of the pull request, and `release.report.markdown`
 */
export function formatReleaseReportMarkdown(report: ReleaseReport, config: Pick<ResolvedRelizyConfig, 'credit'> & Partial<Pick<ResolvedRelizyConfig, 'repo'>>): string {
  if (report.mergePreview) {
    return `${report.mergePreview.markdown}\n`
  }

  const failed = report.status === 'failed'
  // A failed release only tells its error, and what already left the machine (published packages, pushed commit)
  const packages = failed
    ? []
    : getMarkdownPackages(report)
  const summary = failed
    ? report.steps.filter(step => step.status === 'done' && LASTING_STEPS.has(step.name)).map(step => getStepEntry(step, report))
    // A skipped step is left out: a project that only versions would get a table of skipped steps
    : getReleaseSummary(report, { versions: packages.length === 0 }).filter(entry => entry.status !== 'skipped')
  // The tables of the packages give the versions and the tags: the summary tells what the release did
  const rows = summary.map(({ label, value, code, status, links = [] }) => {
    const icon = status && status !== 'skipped'
      ? `${STATUS_ICONS[status]} `
      : label === 'AI'
        ? '✨ '
        : ''
    let text = code
      ? `\`${value}\``
      : value
    // A link replaces its label in the value, else follows it
    const others = links.filter((link) => {
      if (!code && text.includes(link.label)) {
        text = text.replace(link.label, formatMarkdownLink(link))
        return false
      }
      return true
    })
    // Beyond 2, the value counts what the step created (`13 releases on github`): no list of links
    const linksText = others.length > 0 && others.length <= RELEASE_NAME_MAX_VERSIONS
      ? `<br>${others.map(formatMarkdownLink).join(' · ')}`
      : ''
    return `| ${icon}**${label}** | ${text}${linksText} |`
  })

  const lines = [
    ...getMarkdownHeadline(report),
    ...(rows.length > 0
      ? [
          '| Step | Result |',
          '| --- | --- |',
          ...rows,
          '',
        ]
      : []),
    ...packages,
    `<sub>${getMarkdownFooter(report, config)}</sub>`,
  ]

  return `${lines.join('\n').trim()}\n`
}

function getMarkdownFooter(report: ReleaseReport, config: Pick<ResolvedRelizyConfig, 'credit'> & Partial<Pick<ResolvedRelizyConfig, 'repo'>>): string {
  const credit = formatCommentCredit(config)
  const branch = report.git
    ? `\`${report.git.branch}\``
    : ''
  return [
    branch,
    formatUtcDate(new Date()),
    credit && `by ${credit}`,
  ].filter(Boolean).join(' · ')
}

/**
 * Name of a group or a package in an output: `@acme/ui-kit` gives `acme_ui_kit`
 */
function toOutputName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

/**
 * The outputs of the report: `released`, `status`, `version`, `tags`,
 * `packages` (comma-separated `name@version`), `branch`, `commit`,
 * `dist_tags`, `urls` (what the release created), `install`,
 * `synced_branches` (the branches that have the release, or its pull request,
 * after the sync) and `failed_steps` (the steps that failed without stopping it). With staged
 * versions, also `staged`, `stage_ids`, `awaiting_approval` and `publish_auth`. When the
 * release happened, also `group_<name>_version` for each `unified`/`selective`
 * version group and `package_<name>_version` for each released package
 */
export function getReleaseReportOutputs(report: ReleaseReport): Record<string, string> {
  const groups = report.released
    ? report.release?.groups ?? []
    : []
  const packages = (report.release?.groups ?? []).flatMap(group => group.packages)

  const versions = Object.fromEntries([
    ...groups.flatMap(group => group.name && group.version
      ? [
          [`group_${toOutputName(group.name)}_version`, group.version],
        ]
      : []),
    ...groups.flatMap(group => group.packages).map(pkg => [`package_${toOutputName(pkg.name)}_version`, pkg.newVersion]),
  ])

  return {
    released: String(report.released),
    status: report.status,
    version: report.version ?? '',
    tags: report.tags.join(','),
    packages: packages.map(pkg => `${pkg.name}@${pkg.newVersion}`).join(','),
    branch: report.git?.branch ?? '',
    commit: report.git?.commit ?? '',
    dist_tags: report.publish?.tags.join(',') ?? '',
    urls: report.steps.flatMap(step => step.links ?? []).map(link => link.url).join(','),
    install: report.publish?.install ?? '',
    synced_branches: report.sync?.branches.filter(branch => !['conflict', 'failed'].includes(branch.status)).map(branch => branch.branch).join(',') ?? '',
    failed_steps: report.steps.filter(step => step.status === 'failed').map(step => step.name).join(','),
    ...getStagedOutputs(report),
    ...versions,
  }
}

/**
 * Only when the run staged a version, so a run without staging keeps exactly
 * its outputs: `staged` (`true`), `stage_ids`, `awaiting_approval` (the
 * versions not approved yet) and `publish_auth`
 */
function getStagedOutputs(report: ReleaseReport): Record<string, string> {
  const staged = report.publish?.staged ?? []
  if (staged.length === 0) {
    return {}
  }

  return {
    staged: 'true',
    stage_ids: staged.flatMap(version => version.stageId ?? []).join(','),
    awaiting_approval: staged.filter(version => !version.approved).map(version => `${version.name}@${version.version}`).join(','),
    publish_auth: report.publish?.auth ?? '',
  }
}

const OUTPUT_DELIMITER = 'RELIZY_SUMMARY_EOF'

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/**
 * Write the report where it is expected: the outputs and the summary of the
 * GitHub Actions run (`release.report.github`), and the files of
 * `release.report.json` and `release.report.dotenv`. Written in dry-run too,
 * where `released` is `false`, and by a merge preview only computed (nothing posted).
 */
export function writeReleaseReport({ config, report }: { config: ResolvedRelizyConfig, report: ReleaseReport }): void {
  const reportConfig: ReleaseReportConfig = config.release.report ?? {}
  const outputs = getReleaseReportOutputs(report)
  const markdown = formatReleaseReportMarkdown(report, config)

  try {
    if (reportConfig.github !== false && process.env.GITHUB_ACTIONS === 'true') {
      if (process.env.GITHUB_OUTPUT) {
        const lines = [
          ...Object.entries(outputs),
          [
            'report',
            JSON.stringify(report),
          ],
        ].map(([name, value]) => `${name}=${value}`)
        // Multiline: the markdown summary, to reuse in another step (comment, message)
        lines.push(`summary<<${OUTPUT_DELIMITER}`, markdown.trimEnd(), OUTPUT_DELIMITER)
        appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
      }

      if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown)
      }

      logger.debug('Release report written to the outputs and the summary of the GitHub Actions run')
    }

    if (reportConfig.json) {
      writeFile(resolve(config.cwd, reportConfig.json), `${JSON.stringify(report, null, 2)}\n`)
      logger.debug(`Release report written to ${reportConfig.json}`)
    }

    if (reportConfig.markdown) {
      writeFile(resolve(config.cwd, reportConfig.markdown), markdown)
      logger.debug(`Release report written to ${reportConfig.markdown}`)
    }

    if (reportConfig.dotenv) {
      // Without `install` (`pnpm add ...`): no value has a space, the file can be sourced
      const lines = Object.entries(outputs).filter(([name]) => name !== 'install').map(([name, value]) => `RELIZY_${name.toUpperCase()}=${value}`)
      writeFile(resolve(config.cwd, reportConfig.dotenv), `${lines.join('\n')}\n`)
      logger.debug(`Release report written to ${reportConfig.dotenv}`)
    }
  }
  catch (error) {
    // The release is done: a report that cannot be written does not fail it
    logger.warn('The release report could not be written:', error)
  }
}
