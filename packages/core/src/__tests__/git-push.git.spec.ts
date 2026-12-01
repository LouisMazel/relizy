import type { GitRepository } from '../../../../tests/git-repository'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGitRepository } from '../../../../tests/git-repository'
import { pushGitChanges, RejectedPushMergeError } from '../git'

vi.mock('@maz-ui/node', importActual => importActual())

describe('Given pushGitChanges with a real remote', () => {
  const tags = ['v1.1.0', '@acme/cli@0.2.0']
  let repository: GitRepository
  let remote: string
  const warn = vi.fn()
  const remoteGit = (...args: string[]) => execFileSync('git', ['--git-dir', remote, ...args], { encoding: 'utf8' }).trim()
  const push = (options: { mergeTrailers?: string[] } = {}) => pushGitChanges({
    ...options,
    cwd: repository.cwd,
    followTags: true,
    tags,
    logger: { warn },
  })

  beforeEach(() => {
    warn.mockClear()
    repository = createGitRepository('relizy-push-')
    remote = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-push-remote-')))
    execFileSync('git', [
      'init',
      '--quiet',
      '--bare',
      '--initial-branch=main',
      remote,
    ])
    repository.git('remote', 'add', 'origin', remote)
    repository.commit('chore: init', { 'README.md': 'init\n' })
    repository.git('push', '--quiet', '-u', 'origin', 'main')
    repository.commit('chore(release): bump', { 'package.json': '{ "version": "1.1.0" }\n' })
    for (const tag of tags) {
      repository.git('tag', '-a', tag, '-m', tag)
    }
  })

  afterEach(() => {
    repository.remove()
    rmSync(remote, { recursive: true, force: true })
  })

  /** Refuses main only, like a protected branch: a pre-receive hook would refuse the tags too */
  function protectMain() {
    const hook = join(remote, 'hooks', 'update')
    writeFileSync(hook, '#!/bin/sh\nif [ "$1" = refs/heads/main ]; then echo "GH006: Protected branch update failed"; exit 1; fi\n')
    chmodSync(hook, 0o755)
  }

  function disableAtomic() {
    remoteGit('config', 'receive.advertiseAtomic', 'false')
  }

  /** A commit pushed to main of the remote by someone else during the release */
  function commitOnRemote(files: Record<string, string>) {
    const released = repository.git('rev-parse', 'HEAD')
    repository.git('switch', '--quiet', '--detach', 'origin/main')
    repository.commit('feat: meanwhile', files)
    repository.git('push', '--quiet', 'origin', 'HEAD:refs/heads/main')
    repository.git('update-ref', 'refs/remotes/origin/main', `${released}~1`)
    repository.git('switch', '--quiet', 'main')
  }

  describe('When the rejected push is recovered with a merge', () => {
    const TRAILERS = ['Co-authored-by: A <a@b.c>', 'Co-authored-by: D <d@e.f>']

    beforeEach(() => commitOnRemote({ 'other.js': 'x' }))

    it('Then the merge commit has the message of git without trailers', async () => {
      await push()

      expect(remoteGit('log', '-1', '--format=%B', 'main')).toContain('Merge remote-tracking branch \'origin/main\'')
      expect(remoteGit('log', '-1', '--format=%(trailers)', 'main')).toBe('')
    })

    it('Then git reads the trailers given, the released commit and its tags unchanged', async () => {
      const released = repository.git('rev-parse', 'HEAD')

      await push({ mergeTrailers: TRAILERS })

      expect(remoteGit('log', '-1', '--format=%s', 'main')).toBe('Merge remote-tracking branch \'origin/main\'')
      expect(remoteGit('log', '-1', '--format=%(trailers)', 'main')).toBe(TRAILERS.join('\n'))
      expect(remoteGit('rev-parse', 'v1.1.0^{commit}')).toBe(released)
    })
  })

  describe.each([
    { atomic: true },
    { atomic: false },
  ])('When the remote supports atomic pushes: $atomic', ({ atomic }) => {
    beforeEach(() => {
      if (!atomic) {
        disableAtomic()
      }
    })

    it('Then pushes the branch and its tags', async () => {
      await push()

      expect(remoteGit('rev-parse', 'main')).toBe(repository.git('rev-parse', 'HEAD'))
      expect(remoteGit('tag').split('\n').sort()).toEqual([...tags].sort())
      expect(warn).toHaveBeenCalledTimes(atomic
        ? 0
        : 1)
    })

    it('Then a refused branch leaves neither the commit nor the tags on the remote, even with push.followTags', async () => {
      protectMain()
      const before = remoteGit('rev-parse', 'main')
      repository.git('config', 'push.followTags', 'true')

      await expect(push()).rejects.toThrow('GH006')

      expect(remoteGit('rev-parse', 'main')).toBe(before)
      expect(remoteGit('tag')).toBe('')
      // The state the resume hint relies on
      expect(repository.git('tag').split('\n')).toHaveLength(2)

      rmSync(join(remote, 'hooks', 'update'))
      repository.git('config', 'push.followTags', 'false')
      repository.git('push', '--quiet')
      repository.git('push', '--quiet', '--follow-tags')
      expect(remoteGit('tag').split('\n').sort()).toEqual([...tags].sort())
    })

    it('Then a branch that moved is merged and pushed, the tags on the release commit', async () => {
      const released = repository.git('rev-parse', 'HEAD')
      commitOnRemote({ 'index.js': 'meanwhile\n' })

      await push()

      expect(remoteGit('rev-parse', 'main')).toBe(repository.git('rev-parse', 'HEAD'))
      expect(remoteGit('rev-parse', 'v1.1.0^{}')).toBe(released)
      expect(remoteGit('merge-base', '--is-ancestor', released, 'main')).toBe('')
    })

    it('Then a branch that moved and refuses the retry gets no tag', async () => {
      commitOnRemote({ 'index.js': 'meanwhile\n' })
      protectMain()

      await expect(push()).rejects.toThrow('GH006')

      expect(remoteGit('tag')).toBe('')
    })

    it('Then a branch that moved and conflicts gets the tags alone, with the error telling how to merge', async () => {
      commitOnRemote({ 'package.json': '{ "version": "9.9.9" }\n' })
      const before = remoteGit('rev-parse', 'main')

      await expect(push()).rejects.toBeInstanceOf(RejectedPushMergeError)

      expect(remoteGit('rev-parse', 'main')).toBe(before)
      expect(remoteGit('tag').split('\n').sort()).toEqual([...tags].sort())
      expect(repository.git('status', '--porcelain')).toBe('')
    })
  })

  it('When a branch refused by its protection is merged through a pull request (merge commit), Then the tags are pushed from the branch', async () => {
    protectMain()
    const released = repository.git('rev-parse', 'HEAD')
    await expect(push()).rejects.toThrow('GH006')

    // The commands of the guide "Resume a release", the pull request merged by the provider
    repository.git('push', '--quiet', 'origin', 'HEAD:refs/heads/release-1.1.0')
    const merge = remoteGit('-c', 'user.name=GitHub', '-c', 'user.email=noreply@example.com', 'commit-tree', 'release-1.1.0^{tree}', '-p', 'main', '-p', 'release-1.1.0', '-m', 'Merge pull request #1')
    remoteGit('update-ref', 'refs/heads/main', merge)
    repository.git('pull', '--quiet', '--ff-only')
    repository.git('push', '--quiet', '--follow-tags')

    expect(remoteGit('rev-parse', 'v1.1.0^{}')).toBe(released)
    expect(remoteGit('tag').split('\n').sort()).toEqual([...tags].sort())
    expect(remoteGit('rev-parse', 'main')).toBe(merge)
  })
})
