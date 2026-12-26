import type { GitRepository } from '../../../../../tests/git-repository'
import type { ResolvedRelizyConfig } from '../config'
import { logger } from '@maz-ui/node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGitRepository } from '../../../../../tests/git-repository'
import { createMockConfig } from '../../../tests/mocks'
import { generateChangelog } from '../changelog'
import { withPendingPullRequest } from '../pull-requests'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

describe('Given changelog.groupByPr', () => {
  let repository: GitRepository
  let config: ResolvedRelizyConfig

  beforeEach(() => {
    repository = createGitRepository()
    repository.writeJson('.', { name: 'root', version: '1.0.0', private: true })
    repository.writeJson('packages/a', { name: 'a', version: '1.0.0' })
    repository.writeJson('packages/b', { name: 'b', version: '1.0.0' })
    repository.commit('chore: init')
    repository.git('tag', 'v1.0.0')
    repository.git('switch', '--quiet', '-c', 'branch')
    repository.commit('feat: add a', { 'packages/a/index.js': 'a' })
    repository.commit('fix: wip', { 'packages/a/index.js': 'b' })
    repository.commit('fix: typo', { 'packages/b/index.js': 'b' })
    repository.git('switch', '--quiet', 'main')

    config = createMockConfig({
      bump: { type: 'release' },
      monorepo: {
        versionMode: 'selective',
        packages: ['packages/*'],
      },
    })
    config.cwd = repository.cwd
    config.logLevel = 'silent'
    config.detectRewrittenTags = false
    config.noAuthors = true
    config.repo = undefined as any
    config.changelog = { ...config.changelog, groupByPr: true }
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    repository.remove()
  })

  function merge(...message: string[]) {
    repository.git('merge', '--quiet', '--no-ff', 'branch', ...message.flatMap(paragraph => ['-m', paragraph]))
  }

  const generate = (path = '') => generateChangelog({
    pkg: {
      name: path || 'root',
      path: path
        ? `${repository.cwd}/packages/${path}`
        : repository.cwd,
      fromTag: 'v1.0.0',
    },
    config,
    dryRun: true,
    newVersion: '1.1.0',
    include: { title: false, compareLink: false },
  })

  it('When a pull request is merged, Then it is one line in the changelog of the root and of each package', async () => {
    merge('Merge pull request #12 from owner/branch', 'feat(auth): add OAuth')

    expect(await generate()).toMatch(/^### .+\n\n- \*\*auth:\*\* Add OAuth \(#12\)$/)
    expect(await generate('a')).toContain('Add OAuth (#12)')
    expect(await generate('a')).not.toContain('Wip')
    // Only a fix changed it, without the scope of the title
    expect(await generate('b')).toMatch(/^### .*Fix.*\n\n- Add OAuth \(#12\)$/)
  })

  it('When it is off, Then every commit is listed', async () => {
    config.changelog.groupByPr = false
    merge('Merge pull request #12 from owner/branch', 'feat(auth): add OAuth')

    expect(await generate()).toContain('Wip')
  })

  it('When the merge commit has no title, Then it is read from the API, with a token', async () => {
    const fetch = vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ title: 'feat: from the API' }),
    }))
    vi.stubGlobal('fetch', fetch)
    config.repo = { provider: 'github', repo: 'owner/app', domain: 'github.com' } as any
    config.tokens = { ...config.tokens, github: 'token' }
    merge('Merge pull request #12 from owner/branch')

    expect(await generate()).toContain('From the API')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/repos/owner/app/pulls/12'), expect.anything())
  })

  it('When the API fails or there is no token, Then every commit is listed', async () => {
    merge('Merge pull request #12 from owner/branch')
    expect(await generate()).toContain('Wip')

    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    config.repo = { provider: 'github', repo: 'owner/app', domain: 'github.com' } as any
    config.tokens = { ...config.tokens, github: 'token' }
    expect(await generate()).toContain('Wip')
  })

  describe('When the merge commit only has the title of the pull request', () => {
    const mockPullRequest = (pullRequest: Record<string, unknown>) => {
      const fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(pullRequest) }))
      vi.stubGlobal('fetch', fetch)
      config.repo = { provider: 'github', repo: 'owner/app', domain: 'github.com' } as any
      config.tokens = { ...config.tokens, github: 'token' }
      return fetch
    }

    it('Then a long-lived branch, read from the API, keeps its commits and its merge is not a change', async () => {
      const fetch = mockPullRequest({ title: 'feat: release 2.5', head: { ref: 'develop', user: { login: 'owner' } } })
      merge('feat: release 2.5 (#12)')

      const changelog = await generate()
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/repos/owner/app/pulls/12'), expect.anything())
      expect(changelog).toContain('Add a')
      expect(changelog).toContain('Wip')
      expect(changelog).not.toContain('Release 2.5')
    })

    it.each([
      ['another branch', { ref: 'feat/auth', user: { login: 'owner' } }],
      ['the develop branch of a fork', { ref: 'develop', user: { login: 'jane' } }],
    ])('Then %s is one line', async (_, head) => {
      mockPullRequest({ title: 'feat: add OAuth', head })
      merge('feat: add OAuth (#12)')

      expect(await generate()).toContain('Add OAuth')
      expect(await generate()).not.toContain('Wip')
    })

    it('Then it is one line with a warning when the API refuses the token', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      mockPullRequest({})
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 403, text: () => Promise.resolve('') })))
      merge('feat: release 2.5 (#12)')

      expect(await generate()).not.toContain('Wip')
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/branch of the pull request #12.*403/))
    })

    it('Then without token it is one line', async () => {
      merge('feat: add OAuth (#12)')
      expect(await generate()).not.toContain('Wip')
    })

    it('Then on GitLab, where the number is the one of an issue, nothing is read', async () => {
      const fetch = mockPullRequest({ source_branch: 'develop' })
      config.repo = { provider: 'gitlab', repo: 'owner/app', domain: 'gitlab.com' } as any
      config.tokens = { ...config.tokens, gitlab: 'token' }
      merge('feat: add OAuth (#12)')

      expect(await generate()).not.toContain('Wip')
      expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('merge_requests'), expect.anything())
    })
  })

  it('When the pull request of a long-lived branch is not merged yet, Then its commits are listed as they will be', async () => {
    const hashes = repository.git('rev-list', 'main..branch').split('\n')
    repository.git('merge', '--quiet', '--no-ff', 'branch', '-m', 'Merge abc into def')

    const changelog = await withPendingPullRequest({
      number: 12,
      reference: '#12',
      title: 'chore: release',
      branch: 'develop',
      hashes,
    }, () => generate())
    expect(changelog).toContain('Wip')
    expect(changelog).not.toContain('#12')
  })

  it('When the pull request is not merged yet, Then it is grouped as it will be', async () => {
    const hashes = repository.git('rev-list', 'main..branch').split('\n')
    repository.git('merge', '--quiet', '--no-ff', 'branch', '-m', 'Merge abc into def')

    const changelog = await withPendingPullRequest({
      number: 12,
      reference: '#12',
      title: 'feat: add OAuth',
      hashes,
    }, () => generate())
    expect(changelog).toMatch(/^### .+\n\n- Add OAuth \(#12\)$/)
  })
})
