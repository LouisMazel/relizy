/** The guide of the recovery of a failed release */
export const RESUME_GUIDE_URL = 'https://relizy.dev/guide/resume-a-release'

/** The steps a failure leaves the published versions without their release commit nor their tags (`failedStep` of the report) */
const BEFORE_END_OF_PUSH = new Set([
  'Publish',
  'Commit',
  'Push',
])

/**
 * How to resume a release that failed after publishing. In CI (the clone is
 * lost): re-run it from the same commit with `--skip-existing-versions`, never
 * after new commits (they would be tagged with versions that do not contain
 * them). On a laptop: the commit and tags left by a refused push are pushed,
 * the files of a failed commit restored before the same re-run. None when
 * nothing was published, or when the release failed after the push.
 */
export function describeResumeHint({ failedStep, published, startCommit, ci = false, githubActions = false }: {
  /** The step running when the release failed: `failedStep` of the report */
  failedStep: string
  /** The versions published, staged or already on the registry before the failure */
  published: number
  /** The commit the release started from */
  startCommit?: string
  /** The release runs in a CI: its clone, its commit and its tags are lost with the job */
  ci?: boolean
  /** The release runs in GitHub Actions: its re-run keeps the commit */
  githubActions?: boolean
}): string | undefined {
  if (published === 0 || !BEFORE_END_OF_PUSH.has(failedStep)) {
    return undefined
  }

  const versions = published === 1
    ? '1 version is'
    : `${published} versions are`
  const see = `See ${RESUME_GUIDE_URL}`

  // A laptop keeps the release commit and its tags: push them
  if (!ci && failedStep === 'Push') {
    return `${versions} already published, the release commit and its tags are local: push them with "git push --follow-tags". ${see}`
  }

  const commit = startCommit
    ? `from commit ${startCommit.slice(0, 7)} `
    : ''
  // A laptop keeps the files of the bump of a failed commit
  const restore = !ci && failedStep === 'Commit'
    ? ' Restore the files of the release first ("git restore --staged --worktree .", and delete the changelogs it created).'
    : ''
  const rerun = githubActions
    ? ' In GitHub Actions: "Re-run failed jobs".'
    : ''

  return `${versions} already published. To resume, re-run the release ${commit}(the same commit, never after new commits) with --skip-existing-versions.${restore}${rerun} ${see}`
}
