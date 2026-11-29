import type { MergedPullRequest } from '@relizy/core'
import type { GitCommit } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { logger } from '@maz-ui/node'
import { getErrorMessage } from '@maz-ui/utils/helpers/getErrorMessage'
import { getMergedPullRequests, groupCommitsByPullRequest, NEW_PACKAGE_MARKER } from '@relizy/core'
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

const TITLES = Symbol('pull request titles')

/** The title of a pull request whose merge commit does not hold it, read from the API with a token */
async function fetchTitle(config: ResolvedRelizyConfig, { number }: MergedPullRequest): Promise<string | undefined> {
  const provider = config.repo?.provider
  const api = provider === 'github' || provider === 'gitlab'
    ? getProviderApi(config, provider)
    : undefined
  if (!api) {
    return undefined
  }

  try {
    const { title } = await api.request<{ title?: string }>('GET', `${provider === 'github'
      ? '/pulls'
      : '/merge_requests'}/${number}`)
    return title
  }
  catch (error) {
    logger.debug(`Cannot read the title of the pull request ${number}: ${getErrorMessage(error)}`)
    return undefined
  }
}

/** Read once per run, for every changelog */
function getTitle(config: ResolvedRelizyConfig, pullRequest: MergedPullRequest): Promise<string | undefined> {
  const titles = getEventContext()
    ? getRunState(TITLES, () => new Map<string, Promise<string | undefined>>())
    : new Map<string, Promise<string | undefined>>()
  const title = titles.get(pullRequest.reference) ?? fetchTitle(config, pullRequest)
  titles.set(pullRequest.reference, title)

  return title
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

  const merged = getMergedPullRequests({
    // A new package has commits from the whole history
    from: from === NEW_PACKAGE_MARKER
      ? undefined
      : from,
    to,
    cwd: config.cwd,
    longLivedBranches: getLongLivedBranches(config),
    owner: config.repo?.provider === 'github'
      ? config.repo.repo?.split('/')[0]
      : undefined,
  })

  const hashes = new Set(commits.map(({ hash }) => hash))
  const pullRequests = await Promise.all(merged
    .filter(pullRequest => pullRequest.hashes.some(hash => hashes.has(hash)))
    .map(async (pullRequest) => {
      const title = pullRequest.title ?? await getTitle(config, pullRequest)
      return title
        ? { ...pullRequest, title }
        : pullRequest
    }))

  // The pull requests already merged into the branch of the pending one keep their commits
  const pending = pendingPullRequest.getStore()
  const owned = new Set(pullRequests.flatMap(pullRequest => pullRequest.hashes))

  return groupCommitsByPullRequest({
    commits,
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
