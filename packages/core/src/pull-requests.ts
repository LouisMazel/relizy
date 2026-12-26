import type { ParseCommitsConfig } from './commits'
import type { CommitTypes, GitCommit } from './types'
import { parseGitCommit } from './commits'
import { cachedGitRead } from './git-cache'
import { runGitSync } from './git-exec'
import { isAllowedCommit } from './package-commits'

/**
 * The pull requests merged with a merge commit, read from git, and the commits
 * of a changelog grouped by pull request.
 */

/** A pull/merge request merged with a merge commit */
export interface MergedPullRequest {
  /** Its number */
  number: number
  /** Its reference: `#12`, `!12` on GitLab */
  reference: string
  /** Its title, undefined when the merge commit does not hold it */
  title?: string
  /** The branch merged, undefined when the merge commit does not name it (GitHub with the title as its message) */
  branch?: string
  /** The owner of the branch on GitHub, undefined as `branch` */
  owner?: string
  /** Full hash of its merge commit, none before the merge */
  mergeHash?: string
  /** Full hashes of its commits, without the ones of the pull requests merged into its branch */
  hashes: string[]
}

/** The line of a pull request in a changelog: its commits as a single one */
export interface PullRequestCommit extends GitCommit {
  /** The pull request of the line */
  pullRequest: MergedPullRequest
  /** The commits of the line */
  commits: GitCommit[]
}

interface LogCommit {
  hash: string
  parents: string[]
  subject: string
  body: string
}

const LONG_LIVED_BRANCH_REGEX = /^(?:main|master|trunk|develop|development|dev|next|staging|preprod|production|prod|alpha|beta|canary|releases?\/.+)$/

/**
 * Whether a branch stays after its merge (`develop`, `main`, `release/*`...):
 * merging it is not a pull request of its own, the ones merged into it are.
 *
 * @param options - The branch
 * @param options.branch - Its name, a branch without name is not a long-lived one
 * @param options.owner - Its owner on GitHub
 * @param options.repoOwner - Owner of the repository on GitHub: the `main` branch of a fork is not a long-lived one
 * @param options.longLivedBranches - Names of long-lived branches, added to the usual ones
 * @returns Whether it is a long-lived branch
 * @example
 * ```ts
 * isLongLivedBranch({ branch: 'develop' }) // true
 * isLongLivedBranch({ branch: 'develop', owner: 'jane', repoOwner: 'acme' }) // false
 * ```
 */
export function isLongLivedBranch({ branch, owner, repoOwner, longLivedBranches = [] }: {
  branch?: string
  owner?: string
  repoOwner?: string
  longLivedBranches?: string[]
}): boolean {
  return Boolean(branch)
    && (!repoOwner || !owner || repoOwner.toLowerCase() === owner.toLowerCase())
    && (LONG_LIVED_BRANCH_REGEX.test(branch!) || longLivedBranches.includes(branch!))
}

const COMMIT_SEPARATOR = '\x1E'
const FIELD_SEPARATOR = '\x1F'

function readLog({ from, to, cwd }: { from?: string, to: string, cwd: string }): LogCommit[] {
  const range = from
    ? `${from}..${to}`
    : to

  return cachedGitRead({
    key: ['log-parents', range],
    cwd,
    read: () => runGitSync([
      '--no-pager',
      'log',
      '--topo-order',
      range,
      '--pretty=%x1E%H%x1F%P%x1F%s%x1F%b',
    ], { cwd }).split(COMMIT_SEPARATOR).slice(1).map((record) => {
      const [hash = '', parents = '', subject = '', body = ''] = record.split(FIELD_SEPARATOR)

      return {
        hash,
        parents: parents.split(' ').filter(Boolean),
        subject,
        body: body.trim(),
      }
    }),
  })
}

function getFirstLine(text: string): string | undefined {
  return text.split('\n')[0]?.trim() || undefined
}

interface MergeMessage {
  number: number
  reference: string
  title?: string
  /** The branch merged, when the message names it */
  branch?: string
  /** The owner of the branch, on GitHub */
  owner?: string
}

/** What the message of a merge commit says of its pull request, undefined for another merge (`Merge branch 'main' into feature`) */
function parseMergeMessage({ subject, body }: LogCommit): MergeMessage | undefined {
  // GitHub, the owner of a fork before the branch
  const github = /^Merge pull request #(\d+) from ([^/\s]+)\/(\S+)/.exec(subject)
  if (github) {
    return {
      number: Number(github[1]),
      reference: `#${github[1]}`,
      title: getFirstLine(body),
      branch: github[3],
      owner: github[2],
    }
  }

  const gitlab = /See merge request \S*!(\d+)/.exec(body)
  if (gitlab) {
    const title = getFirstLine(body)
    return {
      number: Number(gitlab[1]),
      reference: `!${gitlab[1]}`,
      title: title?.startsWith('See merge request')
        ? undefined
        : title,
      branch: /^Merge branch '([^']+)'/.exec(subject)?.[1],
    }
  }

  const bitbucket = /^Merged in (\S+) \(pull request #(\d+)\)/.exec(subject)
  if (bitbucket) {
    return {
      number: Number(bitbucket[2]),
      reference: `#${bitbucket[2]}`,
      title: getFirstLine(body),
      branch: bitbucket[1],
    }
  }

  // GitHub, with the title of the pull request as the message of the merge commit
  const title = /^(?!Merge )(\S.*) \(#(\d+)\)$/.exec(subject)
  return title
    ? {
        number: Number(title[2]),
        reference: `#${title[2]}`,
        title: title[1],
      }
    : undefined
}

/**
 * The commits of `head` that `target` does not have (`git rev-list target..head`),
 * walked from the newest: it stops once only commits of `target` are left, so a
 * merge costs what it merges, not the whole history.
 */
function getMergedHashes({ target, head, log, positions }: {
  target: string
  head: string
  /** Sorted, each commit before its parents */
  log: LogCommit[]
  positions: Map<string, number>
}): string[] {
  /** The commits to walk, by position: whether `target` has them */
  const queue = new Map<number, boolean>()
  const merged: string[] = []
  const add = (hash: string, inTarget: boolean) => {
    const position = positions.get(hash)
    if (position !== undefined) {
      queue.set(position, inTarget || (queue.get(position) ?? false))
    }
  }

  add(head, false)
  add(target, true)

  while ([
    ...queue.values(),
  ].includes(false)) {
    const position = Math.min(...queue.keys())
    const inTarget = queue.get(position)!
    queue.delete(position)

    const commit = log[position]!
    if (!inTarget) {
      merged.push(commit.hash)
    }
    for (const parent of commit.parents) {
      add(parent, inTarget)
    }
  }

  return merged
}

/**
 * The pull/merge requests merged with a merge commit in a range, from the
 * messages GitHub, GitLab and Bitbucket write. Without network call: a squash or
 * rebase merge leaves no trace of its commits. A commit belongs to the innermost
 * pull request that merged it. The merge of a long-lived branch (`develop` into
 * `main`) is not a pull request of its own, the ones merged into it are: a merge
 * commit that does not name its branch is kept, without `branch`, see
 * `isLongLivedBranch()`.
 *
 * @param options - The range to read
 * @param options.from - The ref to start after (excluded); the whole history of `to` when undefined
 * @param options.to - The ref to read up to, `HEAD` by default
 * @param options.cwd - Directory of the repository
 * @param options.longLivedBranches - Names of long-lived branches, added to the usual ones (`main`, `develop`, `release/*`...)
 * @param options.owner - Owner of the repository on GitHub: the `main` branch of a fork is not a long-lived one
 * @returns The pull requests, the latest merge first
 * @throws The git error (secrets redacted) when `git log` fails, e.g. an unknown ref
 * @example
 * ```ts
 * getMergedPullRequests({ from: 'v1.0.0', cwd })
 * // [{ number: 12, reference: '#12', title: 'feat: add OAuth', mergeHash: 'a1b2...', hashes: ['c3d4...'] }]
 * ```
 */
export function getMergedPullRequests({ from, to = 'HEAD', cwd, longLivedBranches = [], owner }: {
  from?: string
  to?: string
  cwd: string
  longLivedBranches?: string[]
  owner?: string
}): MergedPullRequest[] {
  const log = readLog({ from, to, cwd })
  const positions = new Map(log.map((commit, position) => [commit.hash, position]))

  const pullRequests = log.flatMap((commit) => {
    const [target, head] = commit.parents
    // An octopus merge is never the one of a pull request
    const message = commit.parents.length === 2
      ? parseMergeMessage(commit)
      : undefined

    if (!message || isLongLivedBranch({ ...message, repoOwner: owner, longLivedBranches })) {
      return []
    }

    return [
      {
        number: message.number,
        reference: message.reference,
        ...(message.title && { title: message.title }),
        ...(message.branch && { branch: message.branch }),
        ...(message.owner && { owner: message.owner }),
        mergeHash: commit.hash,
        hashes: getMergedHashes({
          target: target!,
          head: head!,
          log,
          positions,
        }),
      },
    ]
  })

  const owned = new Set<string>()
  for (const pullRequest of pullRequests.toSorted((a, b) => a.hashes.length - b.hashes.length)) {
    pullRequest.hashes = pullRequest.hashes.filter(hash => !owned.has(hash))
    for (const hash of [...pullRequest.hashes, pullRequest.mergeHash]) {
      owned.add(hash)
    }
  }

  return pullRequests
}

const BUMP_RANK: Record<string, number> = { major: 3, minor: 2, patch: 1 }

/** The type of the commit with the strongest bump, the first of `types` for a same bump */
function getStrongestType(commits: GitCommit[], types: CommitTypes): string {
  const order = Object.keys(types)
  const getRank = ({ type }: GitCommit) => {
    const config = types[type]
    return (config && BUMP_RANK[config.semver ?? '']) || 0
  }

  return commits.toSorted((a, b) => getRank(b) - getRank(a) || order.indexOf(a.type) - order.indexOf(b.type))[0]!.type
}

function getUniqueAuthors(commits: GitCommit[]): GitCommit['authors'] {
  const authors = commits.flatMap(commit => [
    commit.author,
    ...(commit.authors ?? []),
  ]).filter(Boolean)

  return authors.filter((author, index) => authors.findIndex(({ name, email }) => name === author.name && email === author.email) === index)
}

/** The scope of a title that names another package says nothing of this one */
function getScope(title: GitCommit | null, commits: GitCommit[], isPackage?: boolean): string {
  const scope = title?.scope ?? ''
  const [first] = commits

  return !isPackage || !first || commits.some(commit => commit.scope === scope)
    ? scope
    : commits.every(commit => commit.scope === first.scope)
      ? first.scope
      : ''
}

function normalizeDescription(description: string): string {
  return description.trim().toLowerCase()
}

/** The lines of a pull request: one for its commits, and one per breaking change */
function getPullRequestLines({ pullRequest, commits, types, includeDeps, scopeMap, typesOfCommits }: Omit<GroupCommitsOptions, 'pullRequests'> & {
  pullRequest: MergedPullRequest & { title: string }
}): GitCommit[] {
  const reference = { type: 'pull-request' as const, value: pullRequest.reference }
  // A breaking change always has its line: it tells how to migrate
  const breaking = commits.filter(commit => commit.isBreaking).map(commit => ({
    ...commit,
    references: [
      reference,
      ...commit.references.filter(({ type, value }) => type !== 'pull-request' || value !== reference.value),
    ],
  }))
  const [first, ...others] = commits.filter(commit => !commit.isBreaking)
  if (!first) {
    return breaking
  }

  const grouped = [first, ...others]
  const title = parseGitCommit({ ...first, message: pullRequest.title, body: '' }, { scopeMap })
  const description = title?.description ?? pullRequest.title

  // The title repeats a breaking change: its line says it all
  const repeated = breaking.find(commit => normalizeDescription(commit.description) === normalizeDescription(description))
  if (repeated) {
    repeated.authors = getUniqueAuthors([repeated, ...grouped])
    return breaking
  }

  const isTitleListed = title
    && isAllowedCommit({
      commit: title,
      type: types[title.type],
      changelog: true,
      includeDeps,
    })
    && (!typesOfCommits || grouped.some(commit => commit.type === title.type))

  const line: PullRequestCommit = {
    ...first,
    message: pullRequest.title,
    // As a squash of a single commit: its body explains the change
    body: others.length === 0
      ? first.body
      : '',
    type: isTitleListed
      ? title.type
      : getStrongestType(grouped, types),
    scope: getScope(title, grouped, typesOfCommits),
    description,
    isBreaking: Boolean(title?.isBreaking) && breaking.length === 0,
    references: [
      reference,
      ...(title?.references ?? []).filter(({ type, value }) => type !== 'hash' && value !== reference.value),
    ],
    authors: getUniqueAuthors(grouped),
    pullRequest,
    commits: grouped,
  }

  return [line, ...breaking]
}

/** The commits to group and how their types are listed */
interface GroupCommitsOptions {
  commits: GitCommit[]
  pullRequests: MergedPullRequest[]
  types: CommitTypes
  includeDeps?: boolean
  scopeMap?: ParseCommitsConfig['scopeMap']
  typesOfCommits?: boolean
}

/**
 * The commits of a changelog with the ones of a same pull request grouped into
 * one, as a squash merge would: its type, scope and description are the ones of
 * the title, at the place of its newest commit. A title that is not
 * conventional, or whose type is not listed, takes the type of the commit with
 * the strongest bump. The breaking changes keep their own line. The commits of
 * no pull request, or of one without title, are kept as is.
 *
 * @param options - The commits and the pull requests
 * @param options.commits - The conventional commits of the changelog, newest first, see `getPackageCommits()`
 * @param options.pullRequests - The pull requests, see `getMergedPullRequests()`
 * @param options.types - The commit types of the changelog
 * @param options.includeDeps - The `chore(deps)` titles are listed, see `isAllowedCommit()`
 * @param options.scopeMap - Renames the scope of the titles
 * @param options.typesOfCommits - Only take the type and the scope of a title when one of the commits has it: for a package of a monorepo, which a pull request can change among others
 * @returns The lines of the changelog: the commits, and a `PullRequestCommit` per pull request
 * @example
 * ```ts
 * const lines = groupCommitsByPullRequest({ commits, pullRequests: getMergedPullRequests({ from, cwd }), types })
 * // the commits "feat: add a" and "fix: wip" of the pull request "feat(auth): add OAuth" give
 * // [{ type: 'feat', scope: 'auth', description: 'add OAuth', references: [{ type: 'pull-request', value: '#12' }], ... }]
 * ```
 */
export function groupCommitsByPullRequest({ commits, pullRequests, ...options }: GroupCommitsOptions): GitCommit[] {
  const pullRequestOf = new Map<string, MergedPullRequest>()
  for (const pullRequest of pullRequests) {
    if (!pullRequest.title) {
      continue
    }
    for (const hash of pullRequest.hashes) {
      pullRequestOf.set(hash, pullRequest)
    }
  }

  const members = new Map<MergedPullRequest, GitCommit[]>()
  for (const commit of commits) {
    const pullRequest = commit.hash && pullRequestOf.get(commit.hash)
    if (pullRequest) {
      members.set(pullRequest, [
        ...(members.get(pullRequest) ?? []),
        commit,
      ])
    }
  }

  // A merge commit named after the title of its pull request is not a change of its own
  const mergeHashes = new Set([
    ...members.keys(),
  ].map(({ mergeHash }) => mergeHash))

  return commits.flatMap((commit) => {
    const pullRequest = commit.hash && pullRequestOf.get(commit.hash)
    if (pullRequest) {
      const group = members.get(pullRequest)!
      return group[0] === commit
        ? getPullRequestLines({ ...options, commits: group, pullRequest: pullRequest as MergedPullRequest & { title: string } })
        : []
    }

    return commit.hash && mergeHashes.has(commit.hash)
      ? []
      : [commit]
  })
}
