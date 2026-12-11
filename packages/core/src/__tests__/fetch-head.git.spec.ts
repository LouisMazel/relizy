import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncGitBranch } from '../branch-sync'
import { assertBranchUpToDateWithRemote, fetchGitTags } from '../git'
import { getGitFetchArgs } from '../git-exec'

vi.mock('@maz-ui/node', importActual => importActual())

describe('Given a repository whose user pulls at the same time', () => {
  let root: string
  let cwd: string

  const git = (args: string[], dir = cwd) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim()

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-fetch-head-')))
    cwd = join(root, 'clone')
    git([
      'init',
      '-q',
      '--bare',
      '-b',
      'main',
      'origin.git',
    ], root)
    git(['clone', '-q', 'origin.git', 'clone'], root)
    for (const [key, value] of [
      ['user.name', 'Test'],
      ['user.email', 'test@example.com'],
      ['commit.gpgsign', 'false'],
      ['tag.gpgsign', 'false'],
    ]) {
      git(['config', key!, value!])
    }
    git(['checkout', '-q', '-B', 'main'])
    git([
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'feat: first',
    ])
    git(['branch', 'develop'])
    git([
      'push',
      '-q',
      '-u',
      'origin',
      'main',
      'develop',
    ])
    git(['tag', 'v1.0.0'])
    git(['push', '-q', 'origin', 'v1.0.0'])
    git(['tag', '-d', 'v1.0.0'])
    writeFileSync(join(cwd, '.git/FETCH_HEAD'), 'the pull of the user\n')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('Then the reads and the syncs leave its FETCH_HEAD as it is', async () => {
    await fetchGitTags({ cwd })
    await assertBranchUpToDateWithRemote({ cwd })
    await syncGitBranch({
      cwd,
      remote: 'origin',
      source: 'main',
      target: 'develop',
    } as any).catch(() => undefined)

    expect(git(['tag'])).toBe('v1.0.0')
    expect(readFileSync(join(cwd, '.git/FETCH_HEAD'), 'utf8')).toBe('the pull of the user\n')
  })

  it('Then git accepts the arguments', () => {
    expect(getGitFetchArgs(['--tags'])).toEqual(['fetch', '--no-write-fetch-head', '--tags'])
  })
})

describe('Given a git that cannot keep FETCH_HEAD', () => {
  it.each([
    ['git version 2.28.1', false],
    ['git version 2.29.0', true],
    ['git version 2.50.1 (Apple Git-155)', true],
    ['git version 3.0.0', true],
    ['unknown', false],
  ])('Then %s is given the option: %s', async (version, supported) => {
    vi.resetModules()
    vi.doMock('node:child_process', () => ({
      execFile: vi.fn(),
      execFileSync: () => version,
    }))
    const { getGitFetchArgs: getArgs } = await import('../git-exec')

    expect(getArgs(['--tags'])).toEqual(supported
      ? ['fetch', '--no-write-fetch-head', '--tags']
      : ['fetch', '--tags'])
    vi.doUnmock('node:child_process')
  })
})
