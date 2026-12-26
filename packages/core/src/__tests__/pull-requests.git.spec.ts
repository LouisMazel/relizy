import type { GitRepository } from '../../../../tests/git-repository'
import type { GitCommit } from '../types'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGitRepository } from '../../../../tests/git-repository'
import { parseCommits } from '../commits'
import { getGitDiff } from '../git-refs'
import { buildChangelogBody } from '../markdown'
import { getMergedPullRequests, groupCommitsByPullRequest } from '../pull-requests'

const types = {
  feat: { title: 'Features', semver: 'minor' as const },
  fix: { title: 'Fixes', semver: 'patch' as const },
  docs: { title: 'Docs', semver: 'patch' as const },
  chore: { title: 'Chore' },
}

describe('Given pull requests merged with a merge commit', () => {
  let repository: GitRepository

  beforeEach(() => {
    repository = createGitRepository()
    repository.commit('chore: init')
    repository.git('tag', 'v1.0.0')
  })
  afterEach(() => repository.remove())

  /** Merge a branch with these commits, the message of the merge commit given as its paragraphs */
  function merge(branch: string, commits: string[], message: string[], into = 'main') {
    repository.git('switch', '--quiet', '-c', branch)
    commits.forEach((commit, index) => repository.commit(commit, { [`${branch.replace('/', '-')}-${index}`]: commit }))
    mergeBranch(branch, message, into)
  }

  function mergeBranch(branch: string, message: string[], into = 'main') {
    repository.git('switch', '--quiet', into)
    repository.git('merge', '--quiet', '--no-ff', branch, ...message.flatMap(paragraph => ['-m', paragraph]))
  }

  const read = () => getMergedPullRequests({ from: 'v1.0.0', cwd: repository.cwd })

  function group(options: { typesOfCommits?: boolean } = {}): GitCommit[] {
    return groupCommitsByPullRequest({
      commits: parseCommits(getGitDiff('v1.0.0', 'HEAD', repository.cwd), {}),
      pullRequests: read(),
      types,
      ...options,
    })
  }

  // Sorted: commits of the same second have no order
  const describeLines = (lines: GitCommit[]) => lines.map(({ type, scope, description }) => `${type}(${scope}): ${description}`).toSorted()

  describe('When the merge commits come from each provider', () => {
    it.each([
      [
        'GitHub',
        ['Merge pull request #12 from owner/branch', 'feat: add OAuth'],
        '#12',
        'feat: add OAuth',
      ],
      [
        'GitHub, the title as the message',
        ['feat: add OAuth (#12)'],
        '#12',
        'feat: add OAuth',
      ],
      [
        'GitLab',
        ['Merge branch \'branch\' into \'main\'', 'feat: add OAuth', 'See merge request group/app!12'],
        '!12',
        'feat: add OAuth',
      ],
      [
        'Bitbucket',
        ['Merged in branch (pull request #12)', 'feat: add OAuth'],
        '#12',
        'feat: add OAuth',
      ],
      [
        'GitHub, without title',
        ['Merge pull request #12 from owner/branch'],
        '#12',
        undefined,
      ],
      [
        'GitLab, without title',
        ['Merge branch \'branch\' into \'main\'', 'See merge request group/app!12'],
        '!12',
        undefined,
      ],
    ])('Then reads the pull request of %s', (_, message, reference, title) => {
      merge('branch', ['feat: a', 'fix: b'], message)

      expect(read()).toEqual([
        expect.objectContaining({ number: 12, reference }),
      ])
      expect(read()[0]!.title).toBe(title)
      expect(read()[0]!.hashes).toHaveLength(2)
    })

    it('Then ignores the merge of a branch naming a pull request', () => {
      merge('branch', ['feat: a'], ['Merge branch \'branch\' into main (#3)'])
      expect(read()).toEqual([])
    })

    it('Then ignores the merge of a branch without pull request', () => {
      merge('branch', ['feat: a'], ['Merge branch \'branch\''])
      expect(read()).toEqual([])
    })
  })

  describe('When a long-lived branch is merged', () => {
    it('Then keeps the pull requests merged into it, and its direct commits as they are', () => {
      repository.git('switch', '--quiet', '-c', 'develop')
      merge('branch', ['feat: a', 'fix: b'], ['Merge pull request #12 from owner/branch', 'feat: add OAuth'], 'develop')
      repository.commit('fix: direct')
      mergeBranch('develop', ['Merge pull request #13 from owner/develop', 'chore: release'])

      expect(read().map(({ reference }) => reference)).toEqual(['#12'])
      expect(describeLines(group())).toEqual(['feat(): add OAuth', 'fix(): direct'])
    })

    it('Then the same branch of a fork is the one of a pull request', () => {
      merge('develop', ['feat: a'], ['Merge pull request #13 from jane/develop', 'feat: add OAuth'])

      expect(getMergedPullRequests({ from: 'v1.0.0', cwd: repository.cwd, owner: 'owner' })).toHaveLength(1)
      expect(getMergedPullRequests({ from: 'v1.0.0', cwd: repository.cwd, owner: 'Jane' })).toHaveLength(0)
    })

    it('Then keeps the one its merge commit does not name, without branch', () => {
      merge('develop', ['feat: a'], ['chore: release (#13)'])
      expect(read()).toEqual([expect.not.objectContaining({ branch: expect.anything() })])
    })

    it('Then gives the branch and the owner of the others', () => {
      merge('branch', ['feat: a'], ['Merge pull request #12 from jane/branch', 'feat: add OAuth'])
      expect(read()).toEqual([expect.objectContaining({ branch: 'branch', owner: 'jane' })])
    })

    it('Then knows the branches given', () => {
      merge('integration', ['feat: a'], ['Merge pull request #13 from owner/integration', 'chore: release'])
      expect(getMergedPullRequests({
        from: 'v1.0.0',
        cwd: repository.cwd,
        longLivedBranches: ['integration'],
      })).toEqual([])
    })
  })

  describe('When a pull request is merged into the branch of another one', () => {
    it('Then each one has its own commits', () => {
      repository.git('switch', '--quiet', '-c', 'outer')
      repository.commit('feat: outer')
      merge('inner', ['fix: inner'], ['Merge pull request #2 from owner/inner', 'fix: the inner one'], 'outer')
      mergeBranch('outer', ['Merge pull request #1 from owner/outer', 'feat: the outer one'])

      expect(read().map(({ reference, hashes }) => [reference, hashes.length]).toSorted()).toEqual([
        ['#1', 1],
        ['#2', 1],
      ])
      expect(describeLines(group())).toEqual(['feat(): the outer one', 'fix(): the inner one'])
    })
  })

  describe('When the base branch is merged back into the one of the pull request', () => {
    it('Then its commits stay out of the pull request', () => {
      repository.git('switch', '--quiet', '-c', 'branch')
      repository.commit('feat: a', { a: 'a' })
      repository.git('switch', '--quiet', 'main')
      repository.commit('fix: direct', { b: 'b' })
      repository.git('switch', '--quiet', 'branch')
      repository.git('merge', '--quiet', '--no-ff', 'main', '-m', 'Merge branch \'main\' into branch')
      mergeBranch('branch', ['Merge pull request #12 from owner/branch', 'feat: add OAuth'])

      expect(describeLines(group())).toEqual(['feat(): add OAuth', 'fix(): direct'])
    })
  })

  describe('When the commits are grouped', () => {
    const message = (title: string) => ['Merge pull request #12 from owner/branch', title]

    it('Then the title gives the type, the scope, the description and the reference', () => {
      merge('branch', ['fix: a', 'fix: wip'], message('feat(auth): add OAuth (#45)'))

      const [line] = group()
      expect(line).toMatchObject({
        type: 'feat',
        scope: 'auth',
        description: 'add OAuth',
        body: '',
        references: [
          { type: 'pull-request', value: '#12' },
          { type: 'pull-request', value: '#45' },
        ],
        pullRequest: { number: 12 },
      })
      expect(buildChangelogBody({
        commits: group(),
        types,
      })).toBe('### Features\n\n- **auth:** Add OAuth (#12, #45)')
    })

    it('Then a title that is not conventional takes the strongest type', () => {
      merge('branch', ['fix: a', 'feat: b', 'docs: c'], message('Add OAuth'))
      expect(describeLines(group())).toEqual(['feat(): Add OAuth'])
    })

    it('Then a title of a type that is not listed takes the strongest type', () => {
      merge('branch', ['fix: a', 'docs: b'], message('wip: OAuth'))
      expect(describeLines(group())).toEqual(['fix(): OAuth'])
    })

    it('Then a package only takes the type of the title when one of its commits has it', () => {
      merge('branch', ['fix: a', 'fix: b'], message('feat: add OAuth'))
      expect(describeLines(group({ typesOfCommits: true }))).toEqual(['fix(): add OAuth'])
    })

    it('Then the body of a single commit is kept', () => {
      merge('branch', ['feat: a\n\nHow to use it.'], message('feat: add OAuth'))
      expect(buildChangelogBody({
        commits: group(),
        types,
        includeCommitBody: true,
      })).toContain('How to use it.')
    })

    it('Then the breaking changes keep their line', () => {
      merge('branch', ['fix: a', 'feat!: drop b\n\nBREAKING CHANGE: use c.', 'fix: wip'], message('feat!: add OAuth'))

      const body = buildChangelogBody({
        commits: group(),
        types,
        includeCommitBody: true,
      })
      expect(describeLines(group())).toEqual(['feat(): add OAuth', 'feat(): drop b'])
      expect(body).toContain('- ⚠️  Drop b (#12)')
      expect(body).toContain('BREAKING CHANGE: use c.')
      expect(body).toContain('- Add OAuth (#12)')
    })

    it('Then a title repeating a breaking change is not listed twice, its authors are kept', () => {
      merge('branch', ['feat!: drop b', 'fix: wip\n\nCo-authored-by: Jane <jane@example.com>'], message('feat!: Drop b'))

      expect(describeLines(group())).toEqual(['feat(): drop b'])
      expect(group()[0]!.authors.map(({ name }) => name)).toContain('Jane')
    })

    it('Then every author is kept', () => {
      merge('branch', ['feat: a', 'fix: b\n\nCo-authored-by: Jane <jane@example.com>'], message('feat: add OAuth'))
      expect(group()[0]!.authors.map(({ name }) => name)).toEqual(['Relizy', 'Jane'])
    })

    it('Then a merge commit named after the title is not a line', () => {
      merge('branch', ['feat: a', 'fix: b'], ['feat: add OAuth (#12)'])
      expect(describeLines(group())).toEqual(['feat(): add OAuth'])
    })

    it('Then a pull request without title keeps its commits', () => {
      merge('branch', ['feat: a', 'fix: b'], ['Merge pull request #12 from owner/branch'])
      expect(describeLines(group())).toEqual(['feat(): a', 'fix(): b'])
    })

    it('Then the direct commits are kept', () => {
      repository.commit('fix: direct')
      merge('branch', ['feat: a'], message('feat: add OAuth'))
      expect(describeLines(group())).toEqual(['feat(): add OAuth', 'fix(): direct'])
    })
  })
})
