import type { GitProvider, PrCommentMode } from '../types'
import type { ResolvedRelizyConfig } from './config'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { detectGitProvider, getCurrentGitBranch, getGitlabAuthHeader, isGitlabJobToken, isInCI } from '@relizy/core'
import { readGitHubEvent } from './merge-preview/context'

/**
 * The auth header of the merge request requests: `PRIVATE-TOKEN`, or
 * `Authorization: Bearer` for an OAuth token (the one of `glab auth login`).
 * Never `JOB-TOKEN`: the job token cannot comment a merge request
 */
function gitlabAuthHeader(token: string): Record<string, string> {
  return getGitlabAuthHeader(token, {})
}

export interface PullRequestInfo {
  /**
   * PR/MR number
   */
  number: number
  /**
   * PR/MR URL
   */
  url: string
  /**
   * Git provider
   */
  provider: GitProvider
  /**
   * Found from a commit, not from an open pull request of the branch: the
   * release of a merge
   */
  ofCommit?: boolean
}

export function getGitHubApiBase(domain?: string): string {
  const apiDomain = domain === 'github.com' || !domain
    ? 'api.github.com'
    : domain
  return apiDomain === 'api.github.com'
    ? `https://${apiDomain}`
    : `https://${apiDomain}/api/v3`
}

export async function findGitHubPR({
  token,
  repo,
  branch,
  domain,
  onRefused,
}: {
  token: string
  repo: string
  branch: string
  domain?: string
  /** The API refused the request: nothing found does not mean none */
  onRefused?: () => void
}): Promise<PullRequestInfo | null> {
  const owner = repo.split('/')[0]
  const head = encodeURIComponent(`${owner}:${branch}`)
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/pulls?state=open&head=${head}`

  logger.debug(`Querying GitHub API for open PRs: ${url}`)

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`GitHub API error (${response.status}): ${errorText}`)
    onRefused?.()
    return null
  }

  const pulls = await response.json() as Array<{ number: number, html_url: string }>

  if (pulls.length === 0) {
    logger.debug('No open PRs found for this branch')
    return null
  }

  const pr = pulls[0]
  logger.debug(`Found PR #${pr.number}: ${pr.html_url}`)

  return {
    number: pr.number,
    url: pr.html_url,
    provider: 'github',
  }
}

export async function findGitLabMR({
  token,
  repo,
  branch,
  domain,
  onRefused,
}: {
  token: string
  repo: string
  branch: string
  domain?: string
  /** The API refused the request: nothing found does not mean none */
  onRefused?: () => void
}): Promise<PullRequestInfo | null> {
  const gitlabDomain = domain || 'gitlab.com'
  const projectPath = encodeURIComponent(repo)
  const url = `https://${gitlabDomain}/api/v4/projects/${projectPath}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`

  logger.debug(`Querying GitLab API for open MRs: ${url}`)

  const response = await fetch(url, {
    headers: {
      ...gitlabAuthHeader(token),
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`GitLab API error (${response.status}): ${errorText}`)
    onRefused?.()
    return null
  }

  const mergeRequests = await response.json() as Array<{ iid: number, web_url: string }>

  if (mergeRequests.length === 0) {
    logger.debug('No open MRs found for this branch')
    return null
  }

  const mr = mergeRequests[0]
  logger.debug(`Found MR !${mr.iid}: ${mr.web_url}`)

  return {
    number: mr.iid,
    url: mr.web_url,
    provider: 'gitlab',
  }
}

function buildPrOverrideInfo(provider: GitProvider, prNumber: number, repo: string, domain?: string): PullRequestInfo | null {
  if (provider === 'github') {
    const githubDomain = domain === 'github.com' || !domain
      ? 'github.com'
      : domain
    return {
      number: prNumber,
      url: `https://${githubDomain}/${repo}/pull/${prNumber}`,
      provider: 'github',
    }
  }

  if (provider === 'gitlab') {
    const gitlabDomain = domain || 'gitlab.com'
    return {
      number: prNumber,
      url: `https://${gitlabDomain}/${repo}/-/merge_requests/${prNumber}`,
      provider: 'gitlab',
    }
  }

  return null
}

/** A pull request of a commit, with where it merges and whether it is merged */
interface CommitPullRequest extends PullRequestInfo {
  merged: boolean
  targetBranch?: string
}

function toPullRequestInfo({ merged: _merged, targetBranch: _targetBranch, ...pr }: CommitPullRequest): PullRequestInfo {
  return pr
}

/**
 * The pull requests of a commit, merged or not: the release of a merge on the
 * default branch comments the pull request it merged
 */
async function listGitHubPrsOfCommit({ token, repo, sha, domain, onRefused }: { token: string, repo: string, sha: string, domain?: string, onRefused?: () => void }): Promise<CommitPullRequest[] | null> {
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/commits/${sha}/pulls`

  logger.debug(`Querying GitHub API for the pull requests of the commit: ${url}`)

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  })

  if (!response.ok) {
    logger.warn(`GitHub API error (${response.status}): ${await response.text()}`)
    onRefused?.()
    return null
  }

  const pulls = await response.json() as Array<{ number: number, html_url: string, merged_at?: string | null, base?: { ref?: string } }>

  return pulls.map(pr => ({
    number: pr.number,
    url: pr.html_url,
    provider: 'github',
    ofCommit: true,
    merged: Boolean(pr.merged_at),
    targetBranch: pr.base?.ref,
  }))
}

/**
 * The merge requests of a commit, merged or not
 */
async function listGitLabMrsOfCommit({ token, repo, sha, domain, onRefused }: { token: string, repo: string, sha: string, domain?: string, onRefused?: () => void }): Promise<CommitPullRequest[] | null> {
  const url = `https://${domain || 'gitlab.com'}/api/v4/projects/${encodeURIComponent(repo)}/repository/commits/${sha}/merge_requests`

  logger.debug(`Querying GitLab API for the merge requests of the commit: ${url}`)

  const response = await fetch(url, {
    headers: {
      ...gitlabAuthHeader(token),
    },
  })

  if (!response.ok) {
    logger.warn(`GitLab API error (${response.status}): ${await response.text()}`)
    onRefused?.()
    return null
  }

  const mergeRequests = await response.json() as Array<{ iid: number, web_url: string, state?: string, target_branch?: string }>

  return mergeRequests.map(mr => ({
    number: mr.iid,
    url: mr.web_url,
    provider: 'gitlab',
    ofCommit: true,
    merged: mr.state === 'merged',
    targetBranch: mr.target_branch,
  }))
}

async function listPrsOfCommit(provider: GitProvider, token: string, repo: string, sha: string, domain?: string, onRefused?: () => void): Promise<CommitPullRequest[]> {
  try {
    const list = provider === 'github'
      ? await listGitHubPrsOfCommit({ token, repo, sha, domain, onRefused })
      : provider === 'gitlab'
        ? await listGitLabMrsOfCommit({ token, repo, sha, domain, onRefused })
        : null

    return list ?? []
  }
  catch (error) {
    logger.warn(`Could not read the pull requests of the commit ${sha}: ${error}`)
    onRefused?.()
    return []
  }
}

/** The pull request of a GitHub Actions run (`pull_request` event): open, or merged by the event that started the run */
function getGitHubRunPullRequest(env: NodeJS.ProcessEnv, repo: string): PullRequestInfo | null {
  if (env.GITHUB_ACTIONS !== 'true' || !env.GITHUB_EVENT_NAME?.startsWith('pull_request')) {
    return null
  }

  const event = readGitHubEvent(env)
  const pullRequest = event?.pull_request
  const isClosed = event?.action === 'closed'
  const isOther = event?.repository?.full_name !== undefined && !isSameRepo(repo, event.repository.full_name)
  if (isOther || (isClosed && pullRequest?.merged !== true) || !Number.isInteger(pullRequest?.number) || typeof pullRequest.html_url !== 'string') {
    return null
  }

  return {
    number: pullRequest.number,
    url: pullRequest.html_url,
    provider: 'github',
    // The release of the merge: its comment takes the place of the merge preview
    ...(isClosed && { ofCommit: true }),
  }
}

/** The merge request of a GitLab pipeline of merge request */
function getGitLabRunPullRequest(env: NodeJS.ProcessEnv, repo: string): PullRequestInfo | null {
  const number = Number(env.CI_MERGE_REQUEST_IID)
  // The commit, the tags and the release are in the target project
  if (env.GITLAB_CI !== 'true' || !Number.isInteger(number) || number <= 0 || !env.CI_MERGE_REQUEST_PROJECT_URL || !isSameRepo(repo, env.CI_MERGE_REQUEST_PROJECT_PATH)) {
    return null
  }

  return {
    number,
    url: `${env.CI_MERGE_REQUEST_PROJECT_URL}/-/merge_requests/${number}`,
    provider: 'gitlab',
  }
}

/** The pull request whose CI run makes the release: the one its maintainer looks at */
function getRunPullRequest(provider: GitProvider, repo: string, env: NodeJS.ProcessEnv = process.env): PullRequestInfo | null {
  if (provider === 'github') {
    return getGitHubRunPullRequest(env, repo)
  }

  return provider === 'gitlab'
    ? getGitLabRunPullRequest(env, repo)
    : null
}

const MANUAL_GITHUB_EVENTS = new Set(['workflow_dispatch', 'repository_dispatch', 'schedule'])
const MANUAL_GITLAB_SOURCES = new Set([
  'web',
  'api',
  'trigger',
  'schedule',
  'chat',
])

/**
 * A run asked by someone or scheduled, not the one of a merge: a push, or what
 * a push starts (a child pipeline, a `workflow_run`)
 */
function isManualRun(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.GITHUB_ACTIONS === 'true') {
    return MANUAL_GITHUB_EVENTS.has(env.GITHUB_EVENT_NAME ?? '')
  }
  if (env.GITLAB_CI === 'true') {
    return MANUAL_GITLAB_SOURCES.has(env.CI_PIPELINE_SOURCE ?? '')
  }

  return !isInCI()
}

/** The forges ignore the case of the repositories */
function isSameRepo(repo: string, other: string | undefined): boolean {
  return repo.toLowerCase() === other?.toLowerCase()
}

function findPrForProvider(provider: GitProvider, token: string, repo: string, branch: string, domain?: string, onRefused?: () => void): Promise<PullRequestInfo | null> {
  if (provider === 'github') {
    return findGitHubPR({
      token,
      repo,
      branch,
      domain,
      onRefused,
    })
  }

  if (provider === 'gitlab') {
    return findGitLabMR({
      token,
      repo,
      branch,
      domain,
      onRefused,
    })
  }

  logger.debug(`PR detection not supported for provider: ${provider}`)
  return Promise.resolve(null)
}

function getProviderToken(config: ResolvedRelizyConfig, provider: GitProvider): string | undefined {
  if (provider === 'github') {
    return config.tokens.github
  }

  if (provider === 'gitlab') {
    return config.tokens.gitlab
  }

  return undefined
}

/**
 * Why a pull request cannot be read nor commented without token, with the
 * ways to give one
 */
export function getMissingTokenReason(provider: 'github' | 'gitlab'): string {
  return provider === 'github'
    ? 'no GitHub token: set RELIZY_GITHUB_TOKEN, GITHUB_TOKEN or GH_TOKEN, or log in with gh auth login'
    : 'no GitLab token: set RELIZY_GITLAB_TOKEN, GITLAB_TOKEN or GITLAB_API_TOKEN, or log in with glab auth login'
}

function getProviderName(provider: 'github' | 'gitlab'): string {
  return provider === 'github'
    ? 'GitHub'
    : 'GitLab'
}

function getUnsupportedReason(provider: GitProvider): string {
  return `the comments are not supported on ${provider}`
}

/** Why the pull requests cannot be commented with the token of the config, undefined when they can */
function getTokenReason(provider: 'github' | 'gitlab', token: string | undefined): string | undefined {
  if (!token) {
    return getMissingTokenReason(provider)
  }

  return provider === 'gitlab' && isGitlabJobToken(token)
    ? 'the job token of GitLab (CI_JOB_TOKEN) cannot comment a merge request: set RELIZY_GITLAB_TOKEN or GITLAB_TOKEN'
    : undefined
}

/**
 * The pull request of a branch and of a commit: the one merged into the
 * branch by the commit (the release of a merge), else the open one of the
 * branch, else the first one of the commit. With `openFirst`, the open one of
 * the branch before the merged one.
 */
async function findReleasePullRequest({ provider, token, repo, domain, branch, sha, openFirst, onRefused }: { provider: GitProvider, token: string, repo: string, domain?: string, branch?: string, sha?: string, openFirst: boolean, onRefused: () => void }): Promise<PullRequestInfo | null> {
  const onBranch = Boolean(branch)

  if (onBranch && openFirst) {
    const open = await findPrForProvider(provider, token, repo, branch!, domain, onRefused)
    if (open) {
      return open
    }
  }

  const ofCommit = sha
    ? await listPrsOfCommit(provider, token, repo, sha, domain, onRefused)
    : []

  // The release of a merge: the pull request merged into the branch, before an
  // open pull request from the branch (the one syncing main into develop)
  const mergedIntoBranch = onBranch
    ? ofCommit.find(pr => pr.merged && pr.targetBranch === branch)
    : undefined
  if (mergedIntoBranch) {
    logger.debug(`Using the pull request merged into ${branch} by the commit ${sha}: #${mergedIntoBranch.number}`)
    return toPullRequestInfo(mergedIntoBranch)
  }

  if (onBranch && !openFirst) {
    logger.debug(`Detecting PR for branch: ${branch}`)
    const pr = await findPrForProvider(provider, token, repo, branch!, domain, onRefused)

    if (pr || !sha) {
      return pr
    }
  }

  logger.debug(`No open PR for the branch, looking for the PR of the commit ${sha}`)

  // A detached HEAD: the pull request the commit merged, else the first one
  const pr = ofCommit.find(candidate => candidate.merged) ?? ofCommit[0]

  return pr
    ? toPullRequestInfo(pr)
    : null
}

interface DetectPullRequestOptions {
  config: ResolvedRelizyConfig
  prNumber?: number
  /**
   * The commit whose pull request is commented when the branch has no open one
   */
  sha?: string
  /**
   * The release is a prerelease: started by hand, it prepares the version of the
   * open pull request of the branch, not the one merged last
   */
  prerelease?: boolean
}

/**
 * The pull request to comment, null when there is none or it cannot be read
 */
export async function detectPullRequest(options: DetectPullRequestOptions): Promise<PullRequestInfo | null> {
  return (await detectPullRequestWithReason(options)).pr
}

/** The pull request of the branch or of the commit, read on the forge */
async function searchPullRequest({ config, provider, repo, sha, openFirst }: {
  config: ResolvedRelizyConfig
  provider: GitProvider
  repo: string
  sha?: string
  openFirst: boolean
}): Promise<{ pr: PullRequestInfo | null, reason?: string }> {
  const branch = getCurrentGitBranch(config.cwd)
  const onBranch = Boolean(branch) && branch !== 'HEAD'

  if (!onBranch && !sha) {
    logger.debug('Cannot detect PR: not on a named branch (detached HEAD)')
    return { pr: null }
  }

  if (provider !== 'github' && provider !== 'gitlab') {
    return {
      pr: null,
      reason: getUnsupportedReason(provider),
    }
  }

  const token = getProviderToken(config, provider)
  const tokenReason = getTokenReason(provider, token)
  if (!token || tokenReason) {
    return { pr: null, reason: tokenReason }
  }

  let isRefused = false
  const pr = await findReleasePullRequest({
    provider,
    token,
    repo,
    domain: config.repo?.domain,
    branch: onBranch
      ? branch
      : undefined,
    sha,
    openFirst,
    onRefused: () => {
      isRefused = true
    },
  })

  return pr || !isRefused
    ? { pr }
    : { pr, reason: `the pull requests could not be read on ${getProviderName(provider)} (see the warnings)` }
}

/**
 * `detectPullRequest`, with why it could not be looked for: no provider, no
 * repository, no token, a job token of GitLab. No reason when there is none.
 */
export async function detectPullRequestWithReason({
  config,
  prNumber,
  sha,
  prerelease = false,
}: DetectPullRequestOptions): Promise<{ pr: PullRequestInfo | null, reason?: string }> {
  const provider = config.repo?.provider as GitProvider | undefined ?? detectGitProvider(config.cwd) ?? undefined
  const repo = config.repo?.repo
  const domain = config.repo?.domain

  if (!provider) {
    return { pr: null, reason: 'no GitHub nor GitLab repository detected (repo.provider of the config)' }
  }

  if (!repo) {
    return { pr: null, reason: 'no repository found (repo of the config)' }
  }

  if (prNumber) {
    logger.debug(`Using CLI override PR number: ${prNumber}`)
    const pr = buildPrOverrideInfo(provider, prNumber, repo, domain)
    return pr
      ? { pr }
      : {
          pr,
          reason: getUnsupportedReason(provider),
        }
  }

  const ofRun = getRunPullRequest(provider, repo)
  if (ofRun) {
    logger.debug(`Using the pull request of the CI run: #${ofRun.number}`)
    return { pr: ofRun }
  }

  return await searchPullRequest({
    config,
    provider,
    repo,
    sha,
    openFirst: prerelease && isManualRun(),
  })
}

export const PR_COMMENT_MARKER = '<!-- relizy-pr-comment -->'

/** Marks the merge preview of a pull request (`relizy merge-preview`), rewritten by the release of its merge */
export const MERGE_PREVIEW_MARKER = '<!-- relizy-merge-preview -->'

/** The first comment holding a marker, the markers by priority */
function findMarkedComment(comments: Array<{ id: number, body: string }>, markers: string[]): number | null {
  for (const marker of markers) {
    const comment = comments.find(candidate => candidate.body?.includes(marker))
    if (comment) {
      return comment.id
    }
  }

  return null
}

async function createGitHubComment({
  token,
  repo,
  prNumber,
  body,
  domain,
}: {
  token: string
  repo: string
  prNumber: number
  body: string
  domain?: string
}): Promise<boolean> {
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/issues/${prNumber}/comments`

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to post PR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

async function findExistingGitHubComment({
  token,
  repo,
  prNumber,
  domain,
  markers,
}: {
  token: string
  repo: string
  prNumber: number
  domain?: string
  markers: string[]
}): Promise<number | null> {
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/issues/${prNumber}/comments?per_page=100`

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to list PR comments (${response.status}): ${errorText}`)
    return null
  }

  return findMarkedComment(await response.json() as Array<{ id: number, body: string }>, markers)
}

async function updateGitHubComment({
  token,
  repo,
  commentId,
  body,
  domain,
}: {
  token: string
  repo: string
  commentId: number
  body: string
  domain?: string
}): Promise<boolean> {
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/issues/comments/${commentId}`

  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to update PR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

async function deleteGitHubComment({
  token,
  repo,
  commentId,
  domain,
}: {
  token: string
  repo: string
  commentId: number
  domain?: string
}): Promise<boolean> {
  const url = `${getGitHubApiBase(domain)}/repos/${repo}/issues/comments/${commentId}`

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to delete the previous PR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

export function getGitLabApiBase(domain?: string): string {
  const gitlabDomain = domain || 'gitlab.com'
  return `https://${gitlabDomain}/api/v4`
}

async function createGitLabComment({
  token,
  repo,
  mrNumber,
  body,
  domain,
}: {
  token: string
  repo: string
  mrNumber: number
  body: string
  domain?: string
}): Promise<boolean> {
  const projectPath = encodeURIComponent(repo)
  const url = `${getGitLabApiBase(domain)}/projects/${projectPath}/merge_requests/${mrNumber}/notes`

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      ...gitlabAuthHeader(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to post MR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

async function findExistingGitLabComment({
  token,
  repo,
  mrNumber,
  domain,
  markers,
}: {
  token: string
  repo: string
  mrNumber: number
  domain?: string
  markers: string[]
}): Promise<number | null> {
  const projectPath = encodeURIComponent(repo)
  const url = `${getGitLabApiBase(domain)}/projects/${projectPath}/merge_requests/${mrNumber}/notes?per_page=100`

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      ...gitlabAuthHeader(token),
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to list MR comments (${response.status}): ${errorText}`)
    return null
  }

  return findMarkedComment(await response.json() as Array<{ id: number, body: string }>, markers)
}

async function updateGitLabComment({
  token,
  repo,
  mrNumber,
  noteId,
  body,
  domain,
}: {
  token: string
  repo: string
  mrNumber: number
  noteId: number
  body: string
  domain?: string
}): Promise<boolean> {
  const projectPath = encodeURIComponent(repo)
  const url = `${getGitLabApiBase(domain)}/projects/${projectPath}/merge_requests/${mrNumber}/notes/${noteId}`

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      ...gitlabAuthHeader(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to update MR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

async function deleteGitLabComment({
  token,
  repo,
  mrNumber,
  noteId,
  domain,
}: {
  token: string
  repo: string
  mrNumber: number
  noteId: number
  domain?: string
}): Promise<boolean> {
  const projectPath = encodeURIComponent(repo)
  const url = `${getGitLabApiBase(domain)}/projects/${projectPath}/merge_requests/${mrNumber}/notes/${noteId}`

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      ...gitlabAuthHeader(token),
    },
  })

  if (!response.ok) {
    const errorText = await response.text()
    logger.warn(`Failed to delete the previous MR comment (${response.status}): ${errorText}`)
    return false
  }

  return true
}

async function postGitLabMrComment({
  token,
  repo,
  pr,
  body,
  mode,
  domain,
  markers,
}: {
  token: string
  repo: string
  pr: PullRequestInfo
  body: string
  mode: PrCommentMode
  domain?: string
  markers: string[]
}): Promise<boolean> {
  const existingNoteId = mode === 'append'
    ? null
    : await findExistingGitLabComment({
        token,
        repo,
        mrNumber: pr.number,
        domain,
        markers,
      })

  if (mode === 'update' && existingNoteId) {
    const updated = await updateGitLabComment({
      token,
      repo,
      mrNumber: pr.number,
      noteId: existingNoteId,
      body,
      domain,
    })
    if (updated) {
      logger.success(`Updated comment on MR !${pr.number}`)
    }
    return updated
  }

  const created = await createGitLabComment({
    token,
    repo,
    mrNumber: pr.number,
    body,
    domain,
  })
  if (created) {
    logger.success(`Posted comment on MR !${pr.number}`)
  }

  // Deleted once the new one is posted: a failed post keeps the previous comment
  if (created && existingNoteId) {
    await deleteGitLabComment({
      token,
      repo,
      mrNumber: pr.number,
      noteId: existingNoteId,
      domain,
    })
  }

  return created
}

async function postGitHubPrComment({
  token,
  repo,
  pr,
  body,
  mode,
  domain,
  markers,
}: {
  token: string
  repo: string
  pr: PullRequestInfo
  body: string
  mode: PrCommentMode
  domain?: string
  markers: string[]
}): Promise<boolean> {
  const existingCommentId = mode === 'append'
    ? null
    : await findExistingGitHubComment({
        token,
        repo,
        prNumber: pr.number,
        domain,
        markers,
      })

  if (mode === 'update' && existingCommentId) {
    const updated = await updateGitHubComment({
      token,
      repo,
      commentId: existingCommentId,
      body,
      domain,
    })
    if (updated) {
      logger.success(`Updated comment on PR #${pr.number}`)
    }
    return updated
  }

  const created = await createGitHubComment({
    token,
    repo,
    prNumber: pr.number,
    body,
    domain,
  })
  if (created) {
    logger.success(`Posted comment on PR #${pr.number}`)
  }

  // Deleted once the new one is posted: a failed post keeps the previous comment
  if (created && existingCommentId) {
    await deleteGitHubComment({
      token,
      repo,
      commentId: existingCommentId,
      domain,
    })
  }

  return created
}

/**
 * Post the comment of a release on its pull request, update the comment
 * holding its marker (`prComment.mode: 'update'`), or post a new one and
 * delete the previous (`'recreate'`). The release of a merge
 * rewrites the merge preview of the pull request: the prediction becomes the
 * result. The merge preview updates (or recreates) its own comment, apart
 * from the comments of the releases (canary, prerelease).
 * Tells why nothing was posted: no token, a job token of GitLab, no
 * repository, a provider without comments, a refused request.
 */

export async function postPrCommentWithReason({
  config,
  pr,
  body,
  marker = PR_COMMENT_MARKER,
}: {
  config: ResolvedRelizyConfig
  pr: PullRequestInfo
  body: string
  marker?: string
}): Promise<{ posted: boolean, reason?: string }> {
  const repo = config.repo?.repo
  const domain = config.repo?.domain
  const isMergePreview = marker === MERGE_PREVIEW_MARKER
  // The merge preview keeps a single comment, recomputed at each push: updated in place, or recreated
  const mode: PrCommentMode = isMergePreview && config.prComment.mode === 'append'
    ? 'update'
    : config.prComment.mode
  const markers = !isMergePreview && pr.ofCommit
    ? [MERGE_PREVIEW_MARKER, marker]
    : [marker]

  if (pr.provider !== 'github' && pr.provider !== 'gitlab') {
    return {
      posted: false,
      reason: getUnsupportedReason(pr.provider),
    }
  }

  const token = getProviderToken(config, pr.provider)
  const tokenReason = getTokenReason(pr.provider, token)
  if (!token || tokenReason) {
    return { posted: false, reason: tokenReason }
  }

  if (!repo) {
    return { posted: false, reason: 'no repository found (repo of the config)' }
  }

  const refused = { posted: false, reason: `the API of ${getProviderName(pr.provider)} refused the comment (see the warnings)` }

  try {
    if (pr.provider === 'github') {
      return await postGitHubPrComment({
        token,
        repo,
        pr,
        body,
        mode,
        domain,
        markers,
      })
        ? { posted: true }
        : refused
    }

    return await postGitLabMrComment({
      token,
      repo,
      pr,
      body,
      mode,
      domain,
      markers,
    })
      ? { posted: true }
      : refused
  }
  catch (error) {
    logger.warn(`Failed to post PR comment: ${error}`)
    return { posted: false, reason: `the comment failed: ${error instanceof Error
      ? error.message
      : String(error)}` }
  }
}
