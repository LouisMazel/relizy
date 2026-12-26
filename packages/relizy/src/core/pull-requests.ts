import type { MergedPullRequest } from '@relizy/core'
import type { GitCommit } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'node:fs'
import { logger } from '@maz-ui/node'
import { getErrorMessage } from '@maz-ui/utils/helpers/getErrorMessage'
import { getMergedPullRequests, groupCommitsByPullRequest, isLongLivedBranch, mapWithConcurrency, NEW_PACKAGE_MARKER } from '@relizy/core'
import fastGlob from 'fast-glob'
import { getEventContext, getRunState } from './events'
import { getProviderApi } from './merge-preview/api'

/**
 * The lines of a changelog grouped by pull request (`changelog.groupByPr`)
 */

const pendingPullRequest = new AsyncLocalStorage<MergedPullRequest>()

/**
 * Run `run` with a pull request that is not merged yet: its commits are grouped
 * as they will be after its merge (the merge preview)
 */
export function withPendingPullRequest<T>(pullRequest: MergedPullRequest | undefined, run: () => T): T {
  return pullRequest
    ? pendingPullRequest.run(pullRequest, run)
    : run()
}

const PULL_REQUESTS = Symbol('pull requests')

interface PullRequestDetails {
  title?: string
  description?: string
  branch?: string
  /** The owner of the branch, on GitHub */
  owner?: string
  /** Why it could not be read */
  error?: string
}

interface PullRequestResponse {
  title?: string
  /** GitHub */
  body?: string | null
  head?: { ref?: string, user?: { login?: string } | null }
  /** GitLab */
  description?: string | null
  source_branch?: string
}

const API_CONCURRENCY = 8

/** The pull request read from the API, with a token: empty without one, or when it cannot be read */
async function fetchPullRequest(config: ResolvedRelizyConfig, number: number): Promise<PullRequestDetails> {
  const provider = config.repo?.provider
  const api = provider === 'github' || provider === 'gitlab'
    ? getProviderApi(config, provider)
    : undefined
  if (!api) {
    return {}
  }

  try {
    const { title, body, description, head, source_branch: sourceBranch } = await api.request<PullRequestResponse>('GET', `${provider === 'github'
      ? '/pulls'
      : '/merge_requests'}/${number}`)

    return {
      title,
      description: (body ?? description) || undefined,
      branch: head?.ref ?? sourceBranch,
      owner: head?.user?.login,
    }
  }
  catch (error) {
    logger.debug(`Cannot read the pull request ${number}: ${getErrorMessage(error)}`)
    // The request and its status, without the response
    return { error: getErrorMessage(error).split(/[\n{]/)[0]!.trim() }
  }
}

/** Read once per run, for every changelog */
function readPullRequest(config: ResolvedRelizyConfig, { number }: MergedPullRequest): Promise<PullRequestDetails> {
  const pullRequests = getEventContext()
    ? getRunState(PULL_REQUESTS, () => new Map<number, Promise<PullRequestDetails>>())
    : new Map<number, Promise<PullRequestDetails>>()
  const pullRequest = pullRequests.get(number) ?? fetchPullRequest(config, number)
  pullRequests.set(number, pullRequest)

  return pullRequest
}

const TEMPLATE_PATTERNS = [
  '{.,.github,docs}/pull_request_template.md',
  '{.,.github,docs}/PULL_REQUEST_TEMPLATE/*.md',
  '.gitlab/merge_request_templates/*.md',
]

function readTemplateLines(cwd: string): Set<string> {
  const files = fastGlob.sync(TEMPLATE_PATTERNS, {
    cwd,
    absolute: true,
    dot: true,
    caseSensitiveMatch: false,
  })

  return new Set(files.flatMap(file => readFileSync(file, 'utf8').split('\n').map(line => line.trim())).filter(Boolean))
}

const TEMPLATE_LINES = Symbol('pull request template lines')

/** The lines of the templates of the repository, read once per run: left as is, they say nothing */
function getTemplateLines(cwd: string): Set<string> {
  if (!getEventContext()) {
    return readTemplateLines(cwd)
  }
  const cache = getRunState(TEMPLATE_LINES, () => new Map<string, Set<string>>())
  const lines = cache.get(cwd) ?? readTemplateLines(cwd)
  cache.set(cwd, lines)

  return lines
}

/**
 * The description of a pull request, without what its author did not write: the
 * comments, the checkboxes, the text of the template and the headings of empty
 * sections. Undefined when nothing is left.
 */
export function cleanDescription(description: string, templateLines: Set<string>): string | undefined {
  const lines = description
    .replaceAll('\r\n', '\n')
    // An unclosed comment hides the rest of the description
    .replaceAll(/<!--[\s\S]*?(?:-->|$)/g, '')
    .split('\n')
    .filter(line => !/^\s*[-*+] \[[ x]\]/i.test(line))
    .filter(line => /^#{1,6} /.test(line) || !templateLines.has(line.trim()))

  // A heading is kept with its content
  const kept = lines.filter((line, index) => {
    if (!/^#{1,6} /.test(line)) {
      return true
    }
    const next = lines.slice(index + 1).find(candidate => candidate.trim())
    return next !== undefined && !/^#{1,6} /.test(next)
  })

  return kept.join('\n').replaceAll(/\n{3,}/g, '\n\n').trim() || undefined
}

/** The description of a merged pull request, cleaned (see `cleanDescription`), from the API with a token */
export async function getPullRequestDescription(config: ResolvedRelizyConfig, pullRequest: MergedPullRequest): Promise<string | undefined> {
  const { description } = await readPullRequest(config, pullRequest)

  return description
    ? cleanDescription(description, getTemplateLines(config.cwd))
    : undefined
}

const BRANCH_WARNED = Symbol('unreadable branch of a pull request')

/** Once per run: a refused token fails for every pull request */
function warnUnreadableBranch({ reference }: MergedPullRequest, error: string): void {
  const state = getEventContext()
    ? getRunState(BRANCH_WARNED, () => ({ warned: false }))
    : { warned: false }
  if (!state.warned) {
    state.warned = true
    logger.warn(`Cannot read the branch of the pull request ${reference}, grouped into one line: if it merges a long-lived branch (develop...), its commits are not listed. The token must be able to read the pull requests (${error})`)
  }
}

/**
 * A merged pull request with what its merge commit does not say, its title or
 * its branch, from the API with a token
 */
async function completePullRequest(config: ResolvedRelizyConfig, pullRequest: MergedPullRequest): Promise<MergedPullRequest> {
  // On GitLab, the `#12` ending a title is an issue
  const isBranchReadable = config.repo?.provider !== 'gitlab' || pullRequest.reference.startsWith('!')
  if (pullRequest.title && (pullRequest.branch || !isBranchReadable)) {
    return pullRequest
  }

  const { title, branch, owner, error } = await readPullRequest(config, pullRequest)
  // Without title, its commits are listed
  if (error && pullRequest.title) {
    warnUnreadableBranch(pullRequest, error)
  }

  return {
    ...pullRequest,
    title: pullRequest.title ?? title,
    // The branch of the merge commit comes with its owner
    ...(!pullRequest.branch && { branch, owner }),
  }
}

/** The branches of `sync.rules` stay after their merge: merging one is not a pull request of its own */
function getLongLivedBranches(config: ResolvedRelizyConfig): string[] {
  return (config.sync?.rules ?? []).flatMap(rule => [rule.from, ...rule.to])
}

/**
 * The lines of a changelog: its commits, the ones of a same merged pull request
 * grouped into one with `changelog.groupByPr`. Only the changelog is grouped: the
 * bump reads the commits.
 */
export async function groupChangelogCommits({ commits, config, packagePath, from, to }: {
  commits: GitCommit[]
  config: ResolvedRelizyConfig
  packagePath: string
  from: string
  to: string
}): Promise<GitCommit[]> {
  if (!config.changelog.groupByPr || commits.length === 0) {
    return commits
  }

  const longLivedBranches = getLongLivedBranches(config)
  const repoOwner = config.repo?.provider === 'github'
    ? config.repo.repo?.split('/')[0]
    : undefined
  const isLongLived = ({ branch, owner }: MergedPullRequest) => isLongLivedBranch({ branch, owner, repoOwner, longLivedBranches })

  const merged = getMergedPullRequests({
    // A new package has commits from the whole history
    from: from === NEW_PACKAGE_MARKER
      ? undefined
      : from,
    to,
    cwd: config.cwd,
    longLivedBranches,
    owner: repoOwner,
  })

  const hashes = new Set(commits.map(({ hash }) => hash))
  const read = await mapWithConcurrency(
    merged.filter(({ hashes: own, mergeHash }) => hashes.has(mergeHash) || own.some(hash => hashes.has(hash))),
    API_CONCURRENCY,
    pullRequest => completePullRequest(config, pullRequest),
  )
  const pullRequests = read.filter(pullRequest => !isLongLived(pullRequest))
  // Named after the title of its pull request, the merge of a long-lived branch is not a change
  const longLivedMerges = new Set(read.filter(isLongLived).map(({ mergeHash }) => mergeHash))

  // The pull requests already merged into the branch of the pending one keep their commits
  const store = pendingPullRequest.getStore()
  const pending = store && !isLongLived(store)
    ? store
    : undefined
  const owned = new Set(pullRequests.flatMap(pullRequest => pullRequest.hashes))

  return groupCommitsByPullRequest({
    commits: commits.filter(({ hash }) => !hash || !longLivedMerges.has(hash)),
    pullRequests: pending
      ? [
          ...pullRequests,
          {
            ...pending,
            hashes: pending.hashes.filter(hash => !owned.has(hash)),
          },
        ]
      : pullRequests,
    types: config.types,
    includeDeps: config.includeDepsCommits,
    scopeMap: config.scopeMap,
    // A pull request titled `feat` can bring a single fix to a package
    typesOfCommits: packagePath !== config.cwd,
  })
}
