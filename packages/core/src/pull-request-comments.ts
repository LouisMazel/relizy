import type { CoreLogger } from './types'
import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { getGithubApiUrl } from './github-api'
import { getGitlabAuthHeader, GITLAB_JOB_TOKEN_MR_COMMENT_WARNING, isGitlabJobToken } from './gitlab-auth'

/**
 * The comment of a program on a pull/merge request, found by a marker and
 * kept up to date, and the pull/merge request of the CI job.
 */

type Env = NodeJS.ProcessEnv

/** The pull/merge request of a CI job, read from its environment */
export interface RunPullRequest {
  /** The forge */
  provider: 'github' | 'gitlab'
  /** Where the pull request lives: `owner/name` (GitHub), the path of the target project (GitLab), even for a fork */
  repo: string
  /** The host of the forge, with its port: `github.com`, `gitlab.com` or a self-hosted one */
  domain: string
  /** Number of the pull request, IID of the merge request */
  number: number
  /** Web page of the pull request */
  url: string
  /** Base URL of the REST API of the forge: `GITHUB_API_URL` (GitHub Enterprise Server and GHE.com), `CI_API_V4_URL` (GitLab under a path or in http) */
  apiUrl: string
  /**
   * Opened from a fork (false when the event is unreadable). On GitHub, the
   * token of a `pull_request` run from a fork is read-only, the one of a
   * `pull_request_target` run can write; on GitLab, the pipeline of a fork
   * runs in the fork
   */
  fork: boolean
  /** `closed` and `merged` only on GitHub, from a `pull_request: closed` event */
  state: 'open' | 'closed' | 'merged'
}

function toNumber(value: unknown): number | undefined {
  const number = Number(value)
  return Number.isInteger(number) && number > 0
    ? number
    : undefined
}

function getHost(url: string | undefined, fallback: string): string {
  try {
    return url
      ? new URL(url).host
      : fallback
  }
  catch {
    return fallback
  }
}

function readEvent(env: Env): Record<string, any> | undefined {
  const path = env.GITHUB_EVENT_PATH
  if (!path || !existsSync(path)) {
    return undefined
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  }
  catch {
    return undefined
  }
}

function sameRepo(one: unknown, other: unknown): boolean {
  return typeof one === 'string' && typeof other === 'string' && one.toLowerCase() === other.toLowerCase()
}

/** A deleted fork has no head repository */
function isFork(head: Record<string, any> | undefined, repo: string): boolean {
  return head?.repo === null || (head?.repo !== undefined && !sameRepo(head.repo.full_name, repo))
}

function getGitHubState(event: Record<string, any>, pullRequest: Record<string, any>): RunPullRequest['state'] {
  if (pullRequest.merged === true) {
    return 'merged'
  }
  return pullRequest.state === 'closed' || event.action === 'closed'
    ? 'closed'
    : 'open'
}

function detectGitHubPullRequest(env: Env): RunPullRequest | undefined {
  const serverUrl = env.GITHUB_SERVER_URL || 'https://github.com'
  const domain = getHost(serverUrl, 'github.com')
  const apiUrl = env.GITHUB_API_URL || getGithubApiUrl(domain)
  const event = readEvent(env)
  const pullRequest = event?.pull_request

  if (pullRequest && toNumber(pullRequest.number)) {
    const repo: string | undefined = pullRequest.base?.repo?.full_name || env.GITHUB_REPOSITORY
    if (!repo) {
      return undefined
    }
    return {
      provider: 'github',
      repo,
      domain,
      number: pullRequest.number,
      url: typeof pullRequest.html_url === 'string'
        ? pullRequest.html_url
        : `${serverUrl}/${repo}/pull/${pullRequest.number}`,
      apiUrl,
      fork: isFork(pullRequest.head, repo),
      state: getGitHubState(event!, pullRequest),
    }
  }

  // Without a readable event: the ref of a run of pull request
  const number = toNumber(env.GITHUB_REF?.match(/^refs\/pull\/(\d+)\/(?:merge|head)$/)?.[1])
  if (!number || !env.GITHUB_REPOSITORY || !env.GITHUB_EVENT_NAME?.startsWith('pull_request')) {
    return undefined
  }
  return {
    provider: 'github',
    repo: env.GITHUB_REPOSITORY,
    domain,
    number,
    url: `${serverUrl}/${env.GITHUB_REPOSITORY}/pull/${number}`,
    apiUrl,
    fork: false,
    state: 'open',
  }
}

function detectGitLabMergeRequest(env: Env): RunPullRequest | undefined {
  const number = toNumber(env.CI_MERGE_REQUEST_IID)
  // The merge request lives in the target project, the pipeline of a fork runs in the fork
  const repo = env.CI_MERGE_REQUEST_PROJECT_PATH || env.CI_PROJECT_PATH
  if (!number || !repo) {
    return undefined
  }
  const domain = getHost(env.CI_SERVER_URL, env.CI_SERVER_HOST || 'gitlab.com')
  const serverUrl = env.CI_SERVER_URL || `https://${domain}`
  const projectUrl = env.CI_MERGE_REQUEST_PROJECT_URL || `${serverUrl}/${repo}`
  const source = env.CI_MERGE_REQUEST_SOURCE_PROJECT_ID
  const target = env.CI_MERGE_REQUEST_PROJECT_ID

  return {
    provider: 'gitlab',
    repo,
    domain,
    number,
    url: `${projectUrl}/-/merge_requests/${number}`,
    apiUrl: env.CI_API_V4_URL || `${serverUrl}/api/v4`,
    fork: Boolean(source && target && source !== target),
    state: 'open',
  }
}

/**
 * The pull request (GitHub Actions) or merge request (GitLab CI) the CI job
 * runs for, read from the environment only, without network call.
 * GitHub: the payload of a `pull_request` or `pull_request_target` event
 * (`GITHUB_EVENT_PATH`), else the ref `refs/pull/<number>/merge` of a
 * `pull_request` run; the host comes from `GITHUB_SERVER_URL` and the API
 * from `GITHUB_API_URL` (GitHub Enterprise). GitLab: a
 * pipeline of merge request (`CI_MERGE_REQUEST_IID`), in the project of the
 * merge request (`CI_MERGE_REQUEST_PROJECT_PATH`), on the host of
 * `CI_SERVER_URL`.
 *
 * @param env - The environment of the job, `process.env` by default
 * @returns The pull request, `undefined` outside a pipeline of pull/merge request
 * @example
 * ```ts
 * const pullRequest = detectRunPullRequest()
 * if (pullRequest) {
 *   await upsertPullRequestComment({ ...pullRequest, token: getEnvForgeToken(pullRequest.provider), marker: '<!-- my-bot -->', body })
 * }
 * ```
 */
export function detectRunPullRequest(env: Env = process.env): RunPullRequest | undefined {
  if (env.GITHUB_ACTIONS === 'true') {
    return detectGitHubPullRequest(env)
  }
  return env.GITLAB_CI === 'true'
    ? detectGitLabMergeRequest(env)
    : undefined
}

/**
 * The token of a forge set in the environment, the way the CLI of relizy
 * reads it. GitHub: `RELIZY_GITHUB_TOKEN`, `GITHUB_TOKEN`, `GH_TOKEN`.
 * GitLab: `RELIZY_GITLAB_TOKEN`, `GITLAB_TOKEN`, `GITLAB_API_TOKEN`, then
 * `CI_JOB_TOKEN` (enough for a release, not for a comment).
 *
 * @param provider - `github` or `gitlab`
 * @param env - The environment, `process.env` by default
 * @returns The first variable set, `undefined` when there is none
 * @example
 * ```ts
 * getEnvForgeToken('github', { GH_TOKEN: 'ghp_x' }) // 'ghp_x'
 * ```
 */
export function getEnvForgeToken(provider: 'github' | 'gitlab', env: Env = process.env): string | undefined {
  const tokens = provider === 'github'
    ? [env.RELIZY_GITHUB_TOKEN, env.GITHUB_TOKEN, env.GH_TOKEN]
    : [
        env.RELIZY_GITLAB_TOKEN,
        env.GITLAB_TOKEN,
        env.GITLAB_API_TOKEN,
        env.CI_JOB_TOKEN,
      ]
  return tokens.find(Boolean)
}

/** How the comment is written: see `upsertPullRequestComment` */
export type PullRequestCommentMode = 'update' | 'append' | 'recreate'

/**
 * What `upsertPullRequestComment` did: `created` a new comment, `updated` the
 * marked one, or `skipped` without writing, with the reason
 */
export type PullRequestCommentResult
  = | {
    action: 'created' | 'updated'
    /** Web page of the comment written, when the forge gives it */
    url?: string
  }
  | {
    action: 'skipped'
    /** Why nothing was written, readable as is */
    reason: string
  }

interface ForgeComment {
  id: number
  body?: string
  html_url?: string
}

interface Forge {
  commentsUrl: string
  commentUrl: (id: number) => string
  headers: Record<string, string>
  updateMethod: 'PATCH' | 'PUT'
  webUrl: (comment: ForgeComment) => string | undefined
}

function getForge({ provider, repo, domain, apiUrl, number, token }: { provider: 'github' | 'gitlab', repo: string, domain?: string, apiUrl?: string, number: number, token: string }): Forge {
  let api = apiUrl
  while (api?.endsWith('/')) {
    api = api.slice(0, -1)
  }
  if (provider === 'github') {
    const base = `${api || getGithubApiUrl(domain || 'github.com')}/repos/${repo}/issues`
    return {
      commentsUrl: `${base}/${number}/comments`,
      commentUrl: id => `${base}/comments/${id}`,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.v3+json' },
      updateMethod: 'PATCH',
      webUrl: comment => comment.html_url,
    }
  }

  const gitlabApi = api || `https://${domain || 'gitlab.com'}/api/v4`
  const serverUrl = gitlabApi.replace(/\/api\/v4$/, '')
  const base = `${gitlabApi}/projects/${encodeURIComponent(repo)}/merge_requests/${number}/notes`
  return {
    commentsUrl: base,
    commentUrl: id => `${base}/${id}`,
    // Never JOB-TOKEN: the job token is refused before
    headers: getGitlabAuthHeader(token, {}),
    updateMethod: 'PUT',
    webUrl: comment => `${serverUrl}/${repo}/-/merge_requests/${number}#note_${comment.id}`,
  }
}

class ForgeError extends Error {
  constructor(readonly method: string, readonly url: string, readonly status: number, readonly text: string, readonly rateLimited: boolean) {
    super(`[${method}] "${url}": ${status}${text
      ? ` ${text}`
      : ''}`)
  }
}

async function request(fetchImpl: typeof fetch, forge: Forge, method: string, url: string, body?: string): Promise<Response> {
  const response = await fetchImpl(url, {
    method,
    headers: body === undefined
      ? forge.headers
      : { ...forge.headers, 'Content-Type': 'application/json' },
    ...(body !== undefined && {
      body: JSON.stringify({ body }),
    }),
  })
  if (!response.ok) {
    const text = await response.text?.().catch(() => '') ?? ''
    const rateLimited = response.headers?.get('x-ratelimit-remaining') === '0' || Boolean(response.headers?.get('retry-after'))
    throw new ForgeError(method, url, response.status, text, rateLimited)
  }
  return response
}

/** The next page: the `Link` header of GitHub and GitLab, or `x-next-page` of GitLab */
function getNextPage(response: Response, url: string): string | undefined {
  const link = response.headers?.get('link')
  for (const part of link?.split(',') ?? []) {
    const [target = '', ...params] = part.split(';').map(value => value.trim())
    if (params.includes('rel="next"') && target.startsWith('<') && target.endsWith('>')) {
      const next = target.slice(1, -1)
      // The token is only sent to the forge
      return new URL(next, url).origin === new URL(url).origin
        ? new URL(next, url).toString()
        : undefined
    }
  }
  const page = response.headers?.get('x-next-page')
  if (!page) {
    return undefined
  }
  const nextUrl = new URL(url)
  nextUrl.searchParams.set('page', page)
  return nextUrl.toString()
}

const MAX_PAGES = 100

async function findMarkedComment(fetchImpl: typeof fetch, forge: Forge, markers: string[], logger?: CoreLogger): Promise<ForgeComment | undefined> {
  const comments: ForgeComment[] = []
  let url: string | undefined = `${forge.commentsUrl}?per_page=100`
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const response = await request(fetchImpl, forge, 'GET', url)
    comments.push(...await response.json() as ForgeComment[])
    url = getNextPage(response, url)
  }
  if (url) {
    logger?.warn?.(`Only the first ${MAX_PAGES * 100} comments were searched for the marker`)
  }

  for (const marker of markers) {
    const comment = comments.find(candidate => candidate.body?.includes(marker))
    if (comment) {
      return comment
    }
  }
  return undefined
}

/** A 403 that is not a rate limit: a read-only token (pull request from a fork) or one without the permission */
function isReadOnly(error: unknown): error is ForgeError {
  return error instanceof ForgeError && error.status === 403 && !error.rateLimited && !/rate limit|abuse|secondary/i.test(error.text)
}

/** Why the token cannot comment, before any call */
function getTokenReason(provider: 'github' | 'gitlab', token: string | undefined): string | undefined {
  if (!token) {
    return provider === 'github'
      ? 'No GitHub token: set GITHUB_TOKEN or GH_TOKEN'
      : 'No GitLab token: set GITLAB_TOKEN to a project, group or personal access token with the api scope'
  }
  return provider === 'gitlab' && isGitlabJobToken(token)
    ? GITLAB_JOB_TOKEN_MR_COMMENT_WARNING
    : undefined
}

function getReadOnlyReason(provider: 'github' | 'gitlab', error: ForgeError): string {
  const kind = provider === 'github'
    ? 'pull request'
    : 'merge request'
  const detail = error.text
    ? `: ${error.text}`
    : ''
  return `The token cannot comment the ${kind} (403): it is read-only, as for a pull request from a fork, or lacks the permission${detail}`
}

async function writeComment({ fetchImpl, forge, mode, existing, body, logger }: { fetchImpl: typeof fetch, forge: Forge, mode: PullRequestCommentMode, existing: ForgeComment | undefined, body: string, logger?: CoreLogger }): Promise<PullRequestCommentResult> {
  if (mode === 'update' && existing) {
    const response = await request(fetchImpl, forge, forge.updateMethod, forge.commentUrl(existing.id), body)
    return {
      action: 'updated',
      url: forge.webUrl(await response.json() as ForgeComment),
    }
  }

  const response = await request(fetchImpl, forge, 'POST', forge.commentsUrl, body)
  const created = await response.json() as ForgeComment

  // Deleted once the new one is posted: a failed post keeps the previous comment
  if (mode === 'recreate' && existing) {
    await request(fetchImpl, forge, 'DELETE', forge.commentUrl(existing.id)).catch((error) => {
      logger?.warn?.(`Could not delete the previous comment: ${error instanceof Error
        ? error.message
        : String(error)}`)
    })
  }
  return {
    action: 'created',
    url: forge.webUrl(created),
  }
}

/**
 * Writes the comment of a program on a pull request (GitHub) or merge request
 * (GitLab), found by a marker it holds (an HTML comment such as
 * `<!-- my-bot -->`, put in `body` by the caller), among all the comments
 * (every page). Makes network calls.
 *
 * - `update` (default): rewrites the marked comment in place, creates it when
 *   there is none: a single comment, never duplicated
 * - `recreate`: posts a new comment, then deletes the marked one: a single
 *   comment, at the bottom of the conversation
 * - `append`: posts a new comment at each call
 *
 * With `onlyIfExists`, nothing is written when no comment holds the marker:
 * to turn a posted comment to "nothing to report" without posting one.
 * GitHub Enterprise Server and self-hosted GitLab by `domain`.
 *
 * @param options - The pull request, the token and the comment
 * @param options.provider - `github` or `gitlab`
 * @param options.repo - The `owner/name` of the repository (GitHub) or the path of the project of the merge request (GitLab)
 * @param options.domain - The host of the forge, `github.com` or `gitlab.com` by default
 * @param options.apiUrl - Base URL of the REST API, instead of the one of `domain`: GHE.com, GitLab under a path or in http (`apiUrl` of `detectRunPullRequest`)
 * @param options.token - A token that can comment: `pull-requests: write` or `issues: write` (GitHub), the `api` scope (GitLab), never the `CI_JOB_TOKEN`
 * @param options.number - Number of the pull request, IID of the merge request
 * @param options.marker - The marker of the comment, or several by priority (the first one found is rewritten)
 * @param options.body - The markdown of the comment, holding the marker to find it next time
 * @param options.mode - `update`, `recreate` or `append`, `update` by default
 * @param options.onlyIfExists - Only rewrite a comment already posted, never create one
 * @param options.fetch - The `fetch` to use, the global one by default
 * @param options.logger - Told when the previous comment cannot be deleted (`recreate`) or the comments are too many to all be searched
 * @returns What was done, with the URL of the comment, or why nothing was: no token, the `CI_JOB_TOKEN` of GitLab, a read-only token (403, as for a pull request from a fork), no marked comment with `onlyIfExists`
 * @throws When a marker is empty (it would match every comment), or the forge answers with another error (a rate limit too): `[<method>] "<url>": <status>` followed by its response
 * @example
 * ```ts
 * const pullRequest = detectRunPullRequest()
 * if (pullRequest) {
 *   const result = await upsertPullRequestComment({
 *     ...pullRequest,
 *     token: getEnvForgeToken(pullRequest.provider),
 *     marker: '<!-- my-bot -->',
 *     body: '<!-- my-bot -->\n### Report\n...',
 *   })
 *   console.log(result.action, result.url ?? result.reason)
 * }
 * ```
 */
export async function upsertPullRequestComment({ provider, repo, domain, apiUrl, token, number, marker, body, mode = 'update', onlyIfExists = false, fetch: fetchImpl = fetch, logger }: {
  provider: 'github' | 'gitlab'
  repo: string
  domain?: string
  apiUrl?: string
  token: string | undefined
  number: number
  marker: string | string[]
  body: string
  mode?: PullRequestCommentMode
  onlyIfExists?: boolean
  fetch?: typeof fetch
  logger?: CoreLogger
}): Promise<PullRequestCommentResult> {
  const markers = Array.isArray(marker)
    ? marker
    : [marker]
  if (markers.length === 0 || markers.some(value => !value)) {
    throw new Error('upsertPullRequestComment needs a marker that is not empty: an empty one matches every comment')
  }

  const tokenReason = getTokenReason(provider, token)
  if (tokenReason) {
    return { action: 'skipped', reason: tokenReason }
  }

  const forge = getForge({
    provider,
    repo,
    domain,
    apiUrl,
    number,
    token: token!,
  })

  try {
    const existing = mode === 'append' && !onlyIfExists
      ? undefined
      : await findMarkedComment(fetchImpl, forge, markers, logger)
    if (onlyIfExists && !existing) {
      return { action: 'skipped', reason: 'No comment holds the marker' }
    }
    return await writeComment({
      fetchImpl,
      forge,
      mode,
      existing,
      body,
      logger,
    })
  }
  catch (error) {
    if (isReadOnly(error)) {
      return {
        action: 'skipped',
        reason: getReadOnlyReason(provider, error),
      }
    }
    throw error
  }
}
