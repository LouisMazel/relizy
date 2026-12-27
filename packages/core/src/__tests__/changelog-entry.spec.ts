import { describe, expect, it } from 'vitest'
import { parseGitCommit } from '../commits'
import { formatChangelogEntry } from '../markdown'

const repo = { provider: 'github', domain: 'github.com', repo: 'acme/app' } as const

describe('Given a change to write out of a changelog', () => {
  const commit = parseGitCommit({
    message: 'feat(app)!: add a :sparkles: menu (#12)',
    body: 'How to use it.',
    shortHash: 'a1b2c3d',
    author: { name: 'Jane', email: 'jane@example.com' },
  }, {})!

  it.each([
    [{}, '- **app:** ⚠️  Add a ✨  menu ([#12](https://github.com/acme/app/pull/12))'],
    [{ scope: false, references: false, breakingMark: false }, '- Add a ✨  menu'],
    [{ scope: false, references: false, breakingMark: false, includeCommitBody: true }, '- Add a ✨  menu\n\n  How to use it.'],
  ])('When the options are %j, Then it is %j', (options, expected) => {
    expect(formatChangelogEntry({ commit, repo, ...options })).toBe(expected)
  })

  it('When it starts with a name that has its own case, Then keeps it', () => {
    expect(formatChangelogEntry({ commit: { ...commit, description: 'macOS 12 is no longer supported' }, scope: false, references: false, breakingMark: false })).toBe('- macOS 12 is no longer supported')
  })
})
