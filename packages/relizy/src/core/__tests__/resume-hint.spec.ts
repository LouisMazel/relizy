import { describeResumeHint } from '../resume-hint'

describe('Given a release that failed', () => {
  it('When it published versions before the end of the push in CI, Then tells to re-run the same commit with --skip-existing-versions', () => {
    expect(describeResumeHint({
      failedStep: 'Push',
      published: 2,
      startCommit: 'abcdef1234567',
      ci: true,
    }))
      .toBe('2 versions are already published. To resume, re-run the release from commit abcdef1 (the same commit, never after new commits) with --skip-existing-versions. See https://relizy.dev/guide/resume-a-release')
    expect(describeResumeHint({
      failedStep: 'Publish',
      published: 1,
      startCommit: 'abcdef1234567',
      ci: true,
      githubActions: true,
    }))
      .toBe('1 version is already published. To resume, re-run the release from commit abcdef1 (the same commit, never after new commits) with --skip-existing-versions. In GitHub Actions: "Re-run failed jobs". See https://relizy.dev/guide/resume-a-release')
  })

  it('When it failed on a laptop, Then the refused push is pushed by hand, the files of a failed commit restored before the re-run', () => {
    expect(describeResumeHint({ failedStep: 'Push', published: 1, startCommit: 'abcdef1234567' }))
      .toBe('1 version is already published, the release commit and its tags are local: push them with "git push --follow-tags". See https://relizy.dev/guide/resume-a-release')
    expect(describeResumeHint({ failedStep: 'Commit', published: 2, startCommit: 'abcdef1234567' }))
      .toBe('2 versions are already published. To resume, re-run the release from commit abcdef1 (the same commit, never after new commits) with --skip-existing-versions. Restore the files of the release first ("git restore --staged --worktree .", and delete the changelogs it created). See https://relizy.dev/guide/resume-a-release')
  })

  it.each([
    { failedStep: 'Publish', published: 0 },
    { failedStep: 'Bump', published: 0 },
    // After the push, except for a canary (which has none)
    { failedStep: 'Approval', published: 2 },
    { failedStep: 'Provider release', published: 3 },
    { failedStep: 'Social media', published: 1 },
  ])('When it failed at $failedStep with $published published, Then there is nothing to resume this way', (failure) => {
    expect(describeResumeHint(failure)).toBeUndefined()
  })
})
