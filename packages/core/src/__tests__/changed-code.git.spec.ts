import type { GitRepository } from '../../../../tests/git-repository'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGitRepository } from '../../../../tests/git-repository'
import { readChangedCode } from '../changed-code'
import { getMergedPullRequests } from '../pull-requests'

describe('Given the code changed by commits', () => {
  let repository: GitRepository

  beforeEach(() => {
    repository = createGitRepository()
    repository.commit('chore: init', { 'src/old.ts': 'a\nb\nc\nd\ne\n' })
    repository.git('tag', 'v1.0.0')
  })
  afterEach(() => repository.remove())

  const head = () => repository.git('rev-parse', 'HEAD')
  const read = (options: Partial<Parameters<typeof readChangedCode>[0]> = {}) => readChangedCode({
    commits: [
      head(),
    ],
    cwd: repository.cwd,
    maxSize: 100_000,
    ...options,
  })

  describe('When a commit is read', () => {
    it('Then gives its files and their diff', () => {
      repository.commit('feat: a', { 'src/a.ts': 'const a = 1\n', 'docs/été.md': 'b\n' })

      expect(read()).toMatchObject({
        files: ['docs/été.md', 'src/a.ts'],
        omitted: [],
      })
      expect(read()!.diff).toContain('+const a = 1')
    })

    it('Then leaves out the lockfiles, the built files, the secrets, the binary files and the files given', () => {
      repository.commit('feat: a', {
        'pnpm-lock.yaml': 'a',
        'packages/a/package-lock.json': 'a',
        'dist/index.js': 'a',
        'packages/a/dist/index.js': 'a',
        'src/__snapshots__/a.ts': 'a',
        '.env': 'a',
        'packages/a/.env.local': 'a',
        'certs/server.PEM': 'a',
        '.npmrc': 'a',
        'logo.png': '\0\0',
        'src/generated/a.ts': 'a',
        'src/a.ts': 'a',
      })

      expect(read({
        exclude: ['src/generated/**'],
      })!.files).toEqual(['src/a.ts'])
    })

    it('Then reads one directory, or several', () => {
      repository.commit('feat: a', { 'packages/a/a.ts': 'a', 'packages/b/b.ts': 'b', 'packages/c/c.ts': 'c' })

      expect(read({ path: 'packages/a' })!.files).toEqual(['packages/a/a.ts'])
      expect(read({ path: ['packages/a', 'packages/c'] })!.files).toEqual(['packages/a/a.ts', 'packages/c/c.ts'])
      expect(read({ path: [] })!.files).toHaveLength(3)
    })

    it('Then masks the known formats of secrets', () => {
      repository.commit('feat: a', {
        'src/a.ts': [
          'const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"',
          'const url = "postgres://admin:hunter2@db.example.com"',
          '-----BEGIN RSA PRIVATE KEY-----',
          'MIIEpAIBAAKCAQEA',
          '-----END RSA PRIVATE KEY-----',
          'const visible = 1',
        ].join('\n'),
      })

      const { diff } = read()!
      expect(diff).not.toMatch(/abcdefghijkl|hunter2|MIIEpAIBAAKCAQEA/)
      expect(diff).toContain('const visible = 1')
    })

    it('Then only keeps the files of the directory', () => {
      repository.commit('feat: a', { 'packages/a/a.ts': 'a', 'packages/ab/a.ts': 'a' })
      expect(read({ path: 'packages/a' })!.files).toEqual(['packages/a/a.ts'])
    })

    it('Then keeps the smallest files that fit, and tells the others', () => {
      repository.commit('feat: a', {
        'src/a.ts': 'a\n',
        'src/b.ts': 'b\n'.repeat(1000),
      })

      const code = read({ maxSize: 500 })!
      expect(code.omitted).toEqual(['src/b.ts'])
      expect(code.diff).toContain('src/a.ts')
      expect(code.diff.length).toBeLessThan(500)
    })

    it('Then gives the deleted and the renamed files', () => {
      repository.git('mv', 'src/old.ts', 'src/new.ts')
      repository.commit('refactor: move')
      expect(read()!.files).toEqual(['src/new.ts'])

      repository.git('rm', '--quiet', 'src/new.ts')
      repository.commit('refactor: remove')
      expect(read()!.files).toEqual(['src/new.ts'])
    })

    it('Then a changed line looking like a header is not one', () => {
      repository.commit('feat: a', { 'src/a.ts': '++ b/fake.ts\ndiff --git a/x b/x\n' })
      expect(read()!.files).toEqual(['src/a.ts'])
    })

    it('Then gives nothing without file left, or for an unknown commit', () => {
      repository.commit('chore: lock', { 'yarn.lock': 'a' })
      expect(read()).toBeUndefined()
      expect(read({
        commits: ['0000000000000000000000000000000000000000'],
      })).toBeUndefined()
      expect(read({ commits: [] })).toBeUndefined()
    })
  })

  describe('When a pull request is read', () => {
    function merge(branch: string, message: string, into = 'main') {
      repository.git('switch', '--quiet', into)
      repository.git('merge', '--quiet', '--no-ff', branch, '-m', message, '-m', 'feat: a title')
    }

    it('Then gives its final diff, without the back and forth', () => {
      repository.git('switch', '--quiet', '-c', 'branch')
      repository.commit('feat: a', { 'src/a.ts': 'const first = 1\n' })
      repository.commit('fix: wip', { 'src/a.ts': 'const second = 2\n' })
      merge('branch', 'Merge pull request #12 from owner/branch')

      const [pullRequest] = getMergedPullRequests({ from: 'v1.0.0', cwd: repository.cwd })
      const { diff } = read({ commits: pullRequest!.hashes, pullRequest })!
      expect(diff).toContain('+const second = 2')
      expect(diff).not.toContain('first')
    })

    it('Then the code of the pull requests merged into its branch is not its own', () => {
      repository.git('switch', '--quiet', '-c', 'outer')
      repository.commit('feat: outer', { 'src/outer.ts': 'a\n' })
      repository.git('switch', '--quiet', '-c', 'inner')
      repository.commit('fix: inner', { 'src/inner.ts': 'a\n' })
      merge('inner', 'Merge pull request #2 from owner/inner', 'outer')
      merge('outer', 'Merge pull request #1 from owner/outer')

      const outer = getMergedPullRequests({ from: 'v1.0.0', cwd: repository.cwd }).find(({ number }) => number === 1)!
      expect(read({ commits: outer.hashes, pullRequest: outer })!.files).toEqual(['src/outer.ts'])
    })
  })
})
