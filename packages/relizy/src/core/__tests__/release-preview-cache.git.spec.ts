import type { GitRepository } from '../../../../../tests/git-repository'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGitRepository } from '../../../../../tests/git-repository'
import * as gitExec from '../../../../core/src/git-exec'
import { previewRelease, previewReleaseNotes } from '../release-preview'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

vi.mock('../../../../core/src/git-exec', async (importActual) => {
  const actual = await importActual<typeof import('../../../../core/src/git-exec')>()
  return {
    ...actual,
    runGitSync: vi.fn(actual.runGitSync),
  }
})

describe('Given previewRelease on a real git repository', () => {
  let repository: GitRepository
  let initialCwd: string

  beforeEach(() => {
    initialCwd = process.cwd()
    repository = createGitRepository()
    process.chdir(repository.cwd)
    repository.writeJson('.', { name: 'root', version: '1.0.0', private: true })
    for (const name of ['a', 'b', 'c']) {
      repository.writeJson(`packages/${name}`, { name, version: '1.0.0' })
    }
    writeFileSync(join(repository.cwd, 'relizy.config.mjs'), `export default {
logLevel: 'silent', noAuthors: true,
monorepo: { versionMode: 'selective', packages: ['packages/*'] },
}
`)
    repository.commit('chore: init')
    repository.git('tag', '-a', 'v1.0.0', '-m', 'v1.0.0')
    repository.commit('feat: all', { 'packages/a/i.js': '', 'packages/b/i.js': '', 'packages/c/i.js': '' })
  })
  afterEach(() => {
    process.chdir(initialCwd)
    repository.remove()
  })

  it('When packages are previewed, Then the same git log is never read twice', async () => {
    vi.mocked(gitExec.runGitSync).mockClear()
    const preview = await previewRelease({ changelog: true })
    const logs = vi.mocked(gitExec.runGitSync).mock.calls.map(([args]) => args.join(' ')).filter(command => command.includes('--name-status') && command.includes('log'))

    expect(preview.released).toBe(true)
    expect(logs.length).toBeGreaterThan(0)
    expect(new Set(logs).size).toBe(logs.length)
  })

  it('When the project has no release notes, Then previewing them reads no commit', async () => {
    vi.mocked(gitExec.runGitSync).mockClear()

    expect(await previewReleaseNotes({ fetchTags: true })).toEqual({ notes: [], forbidden: [] })
    expect(vi.mocked(gitExec.runGitSync).mock.calls.filter(([args]) => args.includes('log'))).toEqual([])
  })

  it('When the tags are fetched, Then the preview sees them, and the next one sees the new commits', async () => {
    const remote = mkdtempSync(join(tmpdir(), 'relizy-remote-'))
    try {
      repository.git('clone', '--quiet', '--bare', repository.cwd, remote)
      repository.git('remote', 'add', 'origin', remote)
      // A lightweight tag: the bare clone has no identity
      repository.git('--git-dir', remote, 'tag', 'v1.0.0-remote.1', 'HEAD')
      expect(repository.git('tag')).not.toContain('remote')
      await previewRelease({ fetchTags: true })
      expect(repository.git('tag')).toContain('v1.0.0-remote.1')

      const before = await previewRelease()
      repository.commit('feat!: breaking', { 'packages/a/b.js': '' })
      const after = await previewRelease()
      expect(before.sets[0]!.newVersion).toBe('1.1.0')
      expect(after.sets[0]!.newVersion).toBe('2.0.0')
    }
    finally {
      rmSync(remote, { recursive: true, force: true })
    }
  })
})
