import type { GitCommit, RawGitCommit } from '@relizy/core'
import { getGitDiff, NEW_PACKAGE_MARKER, tryGitSync } from '@relizy/core'

const REVERT_REGEX = /^(?:revert|reapply)\b/i
const REVERTED_COMMIT_REGEX = /\bThis reverts commit ([\da-f]{7,40})/gi
/** GitHub, for a pull request: `Reverts acme/app#12` */
const REVERTED_PULL_REQUEST_REGEX = /^Reverts (?:[\w.-]+\/[\w.-]+)?#(\d+)\s*$/gim

function readHashes(args: string[], cwd: string): string[] | undefined {
  return tryGitSync(['rev-list', ...args], { cwd })?.split('\n').filter(Boolean)
}

/** A commit, or a merge commit and the ones it brought */
function getCommitsOf(hash: string, cwd: string): string[] {
  return readHashes([`${hash}^1..${hash}`], cwd) ?? []
}

/** The files a commit changes, a merge commit the ones of its branch */
function getFiles(hash: string, cwd: string): string[] {
  return tryGitSync(['diff', '--name-only', '--no-renames', '-z', `${hash}^1`, hash], { cwd })?.split('\0').filter(Boolean) ?? []
}

/** The hashes of the commits before a revert that it names: by hash, by pull request, or by title when a rebase changed the hash */
function getRevertedCommits(revert: RawGitCommit, before: RawGitCommit[], { to, cwd }: { to: string, cwd: string }): string[] {
  const byHash = [...revert.body.matchAll(REVERTED_COMMIT_REGEX)].map(([, hash]) => hash!)
  const byPullRequest = [...revert.body.matchAll(REVERTED_PULL_REQUEST_REGEX)].flatMap(([, number]) => before
    .filter(({ message }) => message.endsWith(`(#${number})`) || message.startsWith(`Merge pull request #${number} `))
    .map(({ hash }) => hash!))
  const isRebased = byHash.length > 0 && byHash.every(hash => tryGitSync(['merge-base', '--is-ancestor', hash, to], { cwd }) === undefined)
  const title = /^revert "(.+)"/i.exec(revert.message)?.[1]
  const byTitle = isRebased && title
    ? before.filter(({ message }) => message === title).slice(0, 1).map(({ hash }) => hash!)
    : []

  return [...byHash, ...byPullRequest, ...byTitle]
}

/** The hashes of the changes undone in the range, with their reverts: nobody ever had them */
function getUndoneCommits({ from, to, cwd }: { from: string, to: string, cwd: string }): Set<string> {
  const start = from === NEW_PACKAGE_MARKER
    ? undefined
    : from
  const commits = getGitDiff(start, to, cwd)
  const undone = new Set<string>()

  // The newest first: a revert itself reverted undoes nothing
  for (const [index, commit] of commits.entries()) {
    if (!commit.hash || undone.has(commit.hash) || !REVERT_REGEX.test(commit.message)) {
      continue
    }

    const before = commits.slice(index + 1)
    const named = getRevertedCommits(commit, before, { to, cwd })
    const hashes = new Set(named.flatMap(hash => getCommitsOf(hash, cwd)))
    const reverted = before.filter(({ hash }) => hash && hashes.has(hash))
    const files = new Set(getFiles(commit.hash, cwd))
    // A revert of a part of the files leaves the rest of the change
    if (reverted.length > 0 && named.flatMap(hash => getFiles(hash, cwd)).every(file => files.has(file))) {
      for (const { hash } of [commit, ...reverted]) {
        undone.add(hash!)
      }
    }
  }

  // A merge that only brought them
  if (undone.size > 0) {
    for (const merge of readHashes(['--merges', start ? `${start}..${to}` : to], cwd) ?? []) {
      const brought = getCommitsOf(merge, cwd).filter(hash => hash !== merge)
      if (brought.length > 0 && brought.every(hash => undone.has(hash))) {
        undone.add(merge)
      }
    }
  }

  return undone
}

/**
 * Without the changes made then undone in the range. The revert of a change
 * already released stays, and says it is one: `Revert "add a menu"`.
 */
export function removeUndoneCommits(commits: GitCommit[], range: { from: string, to: string, cwd: string }): GitCommit[] {
  const undone = getUndoneCommits(range)

  return commits
    .filter(({ hash }) => !hash || !undone.has(hash))
    .map(commit => /^revert "/i.test(commit.message)
      ? { ...commit, description: `Revert "${commit.description.replace(/"$/, '').trimEnd()}"`, body: '' }
      : commit)
}
