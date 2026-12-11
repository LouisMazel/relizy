import type { MergedPullRequest } from '@relizy/core'
import type { GitCommit } from '../types'
import type { ResolvedRelizyConfig } from './config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'node:fs'
import { logger } from '@maz-ui/node'
import { getErrorMessage } from '@maz-ui/utils/helpers/getErrorMessage'
import { getMergedPullRequests, groupCommitsByPullRequest, NEW_PACKAGE_MARKER } from '@relizy/core'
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

interface PullRequestText {
  title?: string
  description?: string
}

/** The pull request read from the API, with a token: empty without one, or when it cannot be read */
async function fetchPullRequest(config: ResolvedRelizyConfig, number: number): Promise<PullRequestText> {
  const provider = config.repo?.provider
  const api = provider === 'github' || provider === 'gitlab'
    ? getProviderApi(config, provider)
    : undefined
  if (!api) {
    return {}
  }

  try {
    const { title, body, description } = await api.request<{ title?: string, body?: string | null, description?: string | null }>('GET', `${provider === 'github'
      ? '/pulls'
      : '/merge_requests'}/${number}`)

    return { title, description: (body ?? description) || undefined }
  }
  catch (error) {
    logger.debug(`Cannot read the pull request ${number}: ${getErrorMessage(error)}`)
    return {}
  }
}

/** Read once per run, for every changelog */
function readPullRequest(config: ResolvedRelizyConfig, { number }: MergedPullRequest): Promise<PullRequestText> {
  const pullRequests = getEventContext()
    ? getRunState(PULL_REQUESTS, () => new Map<number, Promise<PullRequestText>>())
    : new Map<number, Promise<PullRequestText>>()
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
      const title = pullRequest.title ?? (await readPullRequest(config, pullRequest)).title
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
