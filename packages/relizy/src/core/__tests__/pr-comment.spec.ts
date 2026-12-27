import type { PullRequestInfo } from '../pr-comment'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logger } from '@maz-ui/node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runGitSync } from '../../../../core/src/git-exec'
import { createMockConfig } from '../../../tests/mocks'
import { detectPullRequest, detectPullRequestWithReason, findGitHubPR, findGitLabMR, MERGE_PREVIEW_MARKER, postPrCommentWithReason, PR_COMMENT_MARKER } from '../pr-comment'

vi.mock('../../../../core/src/git-exec', async importActual => ({
  ...(await importActual<typeof import('../../../../core/src/git-exec')>()),
  runGitSync: vi.fn(),
}))

globalThis.fetch = vi.fn()

describe('Given findGitHubPR function', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('When an open PR exists for the branch', () => {
    it('Then returns PR number and URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { number: 42, html_url: 'https://github.com/user/repo/pull/42' },
        ]),
      } as Response)

      const result = await findGitHubPR({
        token: 'test-token',
        repo: 'user/repo',
        branch: 'feature/my-branch',
      })

      expect(result).toEqual({
        number: 42,
        url: 'https://github.com/user/repo/pull/42',
        provider: 'github',
      })
    })

    it('Then calls GitHub API with correct parameters', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { number: 1, html_url: 'https://github.com/user/repo/pull/1' },
        ]),
      } as Response)

      await findGitHubPR({
        token: 'my-token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://api.github.com/repos/user/repo/pulls'),
        expect.objectContaining({
          headers: {
            Authorization: 'Bearer my-token',
            Accept: 'application/vnd.github.v3+json',
          },
        }),
      )
    })

    it('Then encodes branch name in URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'feature/special branch',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(encodeURIComponent('user:feature/special branch')),
        expect.anything(),
      )
    })
  })

  describe('When no open PR exists', () => {
    it('Then returns null', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      const result = await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'feature/no-pr',
      })

      expect(result).toBeNull()
    })
  })

  describe('When GitHub API returns an error', () => {
    it('Then returns null', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 401,
        text: () => Promise.resolve('Unauthorized'),
      } as Response)

      const result = await findGitHubPR({
        token: 'bad-token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(result).toBeNull()
    })

    it('Then logs warning with status', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve('Forbidden'),
      } as Response)
      const loggerSpy = vi.spyOn(logger, 'warn')

      await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('GitHub API error (403)'))
    })
  })

  describe('When using custom domain', () => {
    it('Then uses GitHub Enterprise API base URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
        domain: 'github.enterprise.com',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://github.enterprise.com/api/v3/repos/user/repo/pulls'),
        expect.anything(),
      )
    })

    it('Then uses standard API for github.com domain', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
        domain: 'github.com',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://api.github.com/repos/user/repo/pulls'),
        expect.anything(),
      )
    })
  })

  describe('When multiple PRs exist for the branch', () => {
    it('Then returns the first PR', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { number: 10, html_url: 'https://github.com/user/repo/pull/10' },
          { number: 11, html_url: 'https://github.com/user/repo/pull/11' },
        ]),
      } as Response)

      const result = await findGitHubPR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(result?.number).toBe(10)
    })
  })
})

describe('Given findGitLabMR function', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('When an open MR exists for the branch', () => {
    it('Then returns MR number and URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { iid: 7, web_url: 'https://gitlab.com/user/repo/-/merge_requests/7' },
        ]),
      } as Response)

      const result = await findGitLabMR({
        token: 'test-token',
        repo: 'user/repo',
        branch: 'feature/my-branch',
      })

      expect(result).toEqual({
        number: 7,
        url: 'https://gitlab.com/user/repo/-/merge_requests/7',
        provider: 'gitlab',
      })
    })

    it('Then calls GitLab API with correct parameters', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { iid: 1, web_url: 'https://gitlab.com/user/repo/-/merge_requests/1' },
        ]),
      } as Response)

      await findGitLabMR({
        token: 'my-token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://gitlab.com/api/v4/projects/user%2Frepo/merge_requests'),
        expect.objectContaining({
          headers: {
            'PRIVATE-TOKEN': 'my-token',
          },
        }),
      )
    })

    it('Then encodes source branch in URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      await findGitLabMR({
        token: 'token',
        repo: 'user/repo',
        branch: 'feature/special branch',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(`source_branch=${encodeURIComponent('feature/special branch')}`),
        expect.anything(),
      )
    })
  })

  describe('When no open MR exists', () => {
    it('Then returns null', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      const result = await findGitLabMR({
        token: 'token',
        repo: 'user/repo',
        branch: 'feature/no-mr',
      })

      expect(result).toBeNull()
    })
  })

  describe('When GitLab API returns an error', () => {
    it('Then returns null', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 401,
        text: () => Promise.resolve('Unauthorized'),
      } as Response)

      const result = await findGitLabMR({
        token: 'bad-token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(result).toBeNull()
    })

    it('Then logs warning with status', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Internal Server Error'),
      } as Response)
      const loggerSpy = vi.spyOn(logger, 'warn')

      await findGitLabMR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
      })

      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('GitLab API error (500)'))
    })
  })

  describe('When using custom domain', () => {
    it('Then uses custom GitLab domain', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      await findGitLabMR({
        token: 'token',
        repo: 'user/repo',
        branch: 'main',
        domain: 'gitlab.company.com',
      })

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://gitlab.company.com/api/v4/projects/user%2Frepo/merge_requests'),
        expect.anything(),
      )
    })
  })
})

function mockApi(routes: Record<string, unknown[]>) {
  vi.mocked(fetch).mockImplementation((input) => {
    const url = String(input)
    const route = Object.keys(routes).find(suffix => url.includes(suffix))
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve(route
        ? routes[route]
        : []),
    } as Response)
  })
}

describe('Given detectPullRequest function', () => {
  const githubConfig = () => createMockConfig({
    repo: { provider: 'github', domain: 'github.com', repo: 'user/repo' },
    tokens: { github: 'test-token' },
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('When the branch has no open pull request, after a merge', () => {
    /** Answers the API by URL: the open pull requests of the branch, the pull requests of the commit */
    it('Then finds the GitHub pull request of the commit', async () => {
      vi.mocked(runGitSync).mockReturnValue('main')
      mockApi({
        '/commits/abc123/pulls': [
          { number: 12, html_url: 'https://github.com/user/repo/pull/12' },
        ],
      })

      const result = await detectPullRequest({
        config: githubConfig(),
        sha: 'abc123',
      })

      expect(fetch).toHaveBeenCalledWith('https://api.github.com/repos/user/repo/commits/abc123/pulls', expect.anything())
      expect(result).toEqual({
        number: 12,
        url: 'https://github.com/user/repo/pull/12',
        provider: 'github',
        ofCommit: true,
      })
    })

    it('Then finds the GitLab merge request of the commit, from a detached HEAD too', async () => {
      vi.mocked(runGitSync).mockReturnValue('HEAD')
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([
          { iid: 7, web_url: 'https://gitlab.com/user/repo/-/merge_requests/7' },
        ]),
      } as Response)
      const config = createMockConfig({
        repo: { provider: 'gitlab', domain: 'gitlab.com', repo: 'user/repo' },
        tokens: { gitlab: 'glpat-token' },
      })

      const result = await detectPullRequest({ config, sha: 'abc123' })

      expect(fetch).toHaveBeenCalledWith('https://gitlab.com/api/v4/projects/user%2Frepo/repository/commits/abc123/merge_requests', expect.anything())
      expect(result).toEqual({
        number: 7,
        url: 'https://gitlab.com/user/repo/-/merge_requests/7',
        provider: 'gitlab',
        ofCommit: true,
      })
    })

    it('Then keeps the open pull request of the branch first', async () => {
      vi.mocked(runGitSync).mockReturnValue('feat/parser')
      mockApi({
        // The commit is in the open pull request of the branch, not merged
        '/commits/abc123/pulls': [
          {
            number: 3,
            html_url: 'https://github.com/user/repo/pull/3',
            merged_at: null,
            base: { ref: 'main' },
          },
        ],
        '/pulls?': [
          { number: 3, html_url: 'https://github.com/user/repo/pull/3' },
        ],
      })

      const result = await detectPullRequest({
        config: githubConfig(),
        sha: 'abc123',
      })

      expect(result).toEqual({ number: 3, url: 'https://github.com/user/repo/pull/3', provider: 'github' })
    })

    it('Then without commit, only asks the open pull request of the branch', async () => {
      vi.mocked(runGitSync).mockReturnValue('feat/parser')
      mockApi({
        '/pulls?': [
          { number: 3, html_url: 'https://github.com/user/repo/pull/3' },
        ],
      })

      const result = await detectPullRequest({
        config: githubConfig(),
      })

      expect(fetch).toHaveBeenCalledTimes(1)
      expect(result?.number).toBe(3)
    })

    it('Then prefers the pull request merged into the branch over an open one from the branch (main into develop)', async () => {
      vi.mocked(runGitSync).mockReturnValue('main')
      mockApi({
        '/commits/abc123/pulls': [
          {
            number: 30,
            html_url: 'https://github.com/user/repo/pull/30',
            merged_at: null,
            base: { ref: 'develop' },
          },
          {
            number: 12,
            html_url: 'https://github.com/user/repo/pull/12',
            merged_at: '2026-11-27T10:00:00Z',
            base: { ref: 'main' },
          },
        ],
        '/pulls?': [
          { number: 30, html_url: 'https://github.com/user/repo/pull/30' },
        ],
      })

      const result = await detectPullRequest({
        config: githubConfig(),
        sha: 'abc123',
      })

      expect(result).toEqual({
        number: 12,
        url: 'https://github.com/user/repo/pull/12',
        provider: 'github',
        ofCommit: true,
      })
    })

    it('Then prefers the GitLab merge request merged into the branch', async () => {
      vi.mocked(runGitSync).mockReturnValue('main')
      mockApi({
        '/repository/commits/abc123/merge_requests': [
          {
            iid: 30,
            web_url: 'https://gitlab.com/user/repo/-/merge_requests/30',
            state: 'opened',
            target_branch: 'develop',
          },
          {
            iid: 12,
            web_url: 'https://gitlab.com/user/repo/-/merge_requests/12',
            state: 'merged',
            target_branch: 'main',
          },
        ],
        'merge_requests?state=opened': [
          { iid: 30, web_url: 'https://gitlab.com/user/repo/-/merge_requests/30' },
        ],
      })
      const config = createMockConfig({
        repo: { provider: 'gitlab', domain: 'gitlab.com', repo: 'user/repo' },
        tokens: { gitlab: 'glpat-token' },
      })

      const result = await detectPullRequest({ config, sha: 'abc123' })

      expect(result).toMatchObject({ number: 12, provider: 'gitlab', ofCommit: true })
    })

    it('Then prefers the merged pull request of the commit on a detached HEAD', async () => {
      vi.mocked(runGitSync).mockReturnValue('HEAD')
      mockApi({
        '/commits/abc123/pulls': [
          {
            number: 30,
            html_url: 'https://github.com/user/repo/pull/30',
            merged_at: null,
            base: { ref: 'develop' },
          },
          {
            number: 12,
            html_url: 'https://github.com/user/repo/pull/12',
            merged_at: '2026-11-27T10:00:00Z',
            base: { ref: 'main' },
          },
        ],
      })

      expect(await detectPullRequest({
        config: githubConfig(),
        sha: 'abc123',
      })).toMatchObject({ number: 12 })
    })

    it('Then finds nothing without pull request, without error', async () => {
      vi.mocked(runGitSync).mockReturnValue('main')
      mockApi({})

      expect(await detectPullRequest({
        config: githubConfig(),
        sha: 'abc123',
      })).toBeNull()
    })
  })

  describe('When a prerelease has a merged and an open pull request', () => {
    const open = { number: 30, html_url: 'https://github.com/user/repo/pull/30' }
    const merged = {
      number: 12,
      html_url: 'https://github.com/user/repo/pull/12',
      merged_at: '2026-11-27T10:00:00Z',
      base: { ref: 'develop' },
    }

    beforeEach(() => {
      vi.mocked(runGitSync).mockReturnValue('develop')
      vi.stubEnv('GITHUB_ACTIONS', 'true')
      mockApi({
        '/commits/abc123/pulls': [
          {
            ...open,
            merged_at: null,
            base: { ref: 'main' },
          },
          merged,
        ],
        '/pulls?': [open],
      })
    })

    afterEach(() => vi.unstubAllEnvs())

    const detect = (prerelease: boolean) => detectPullRequest({
      config: githubConfig(),
      sha: 'abc123',
      prerelease,
    })

    it('Then comments the open one when it is started by hand', async () => {
      vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch')

      expect(await detect(true)).toEqual({ number: 30, url: open.html_url, provider: 'github' })
    })

    it.each(['push', 'workflow_run'])('Then comments the merged one when its merge started it (%s)', async (event) => {
      vi.stubEnv('GITHUB_EVENT_NAME', event)

      expect(await detect(true)).toMatchObject({ number: 12, ofCommit: true })
    })

    it('Then a stable version still comments the merged one', async () => {
      vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch')

      expect(await detect(false)).toMatchObject({ number: 12, ofCommit: true })
    })

    it('Then comments the merged one when none is open', async () => {
      vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch')
      mockApi({
        '/commits/abc123/pulls': [merged],
      })

      expect(await detect(true)).toMatchObject({ number: 12, ofCommit: true })
    })
  })

  describe('When the release runs in the pipeline of a GitLab merge request', () => {
    const config = () => createMockConfig({
      repo: { provider: 'gitlab', domain: 'gitlab.acme.com', repo: 'group/repo' },
      tokens: { gitlab: 'glpat-token' },
    })

    beforeEach(() => {
      vi.mocked(runGitSync).mockReturnValue('develop')
      // The CI of relizy runs on GitHub Actions: its pull request would win over the merge request
      vi.stubEnv('GITHUB_ACTIONS', undefined)
      vi.stubEnv('GITLAB_CI', 'true')
      vi.stubEnv('CI_PIPELINE_SOURCE', 'merge_request_event')
      vi.stubEnv('CI_MERGE_REQUEST_IID', '1608')
      vi.stubEnv('CI_MERGE_REQUEST_PROJECT_PATH', 'group/repo')
      vi.stubEnv('CI_MERGE_REQUEST_PROJECT_URL', 'https://gitlab.acme.com/group/repo')
      mockApi({
        '/repository/commits/abc123/merge_requests': [
          {
            iid: 1609,
            web_url: 'https://gitlab.acme.com/group/repo/-/merge_requests/1609',
            state: 'merged',
            target_branch: 'develop',
          },
        ],
      })
    })

    afterEach(() => vi.unstubAllEnvs())

    it.each([true, false])('Then comments this one, not the one merged last (prerelease: %s)', async (prerelease) => {
      expect(await detectPullRequest({
        config: config(),
        sha: 'abc123',
        prerelease,
      })).toEqual({
        number: 1608,
        url: 'https://gitlab.acme.com/group/repo/-/merge_requests/1608',
        provider: 'gitlab',
      })
    })

    it('Then --pr-number still wins', async () => {
      expect(await detectPullRequest({
        config: config(),
        prNumber: 3,
      })).toMatchObject({ number: 3 })
    })

    it('When the case of its project differs, Then it is the same', async () => {
      vi.stubEnv('CI_MERGE_REQUEST_PROJECT_PATH', 'Group/Repo')

      expect(await detectPullRequest({
        config: config(),
        sha: 'abc123',
      })).toMatchObject({ number: 1608 })
    })

    it('When it is a child pipeline of a push, Then comments the merged one', async () => {
      vi.stubEnv('CI_PIPELINE_SOURCE', 'parent_pipeline')
      vi.stubEnv('CI_MERGE_REQUEST_IID', '')

      expect(await detectPullRequest({
        config: config(),
        sha: 'abc123',
        prerelease: true,
      })).toMatchObject({ number: 1609, ofCommit: true })
    })

    it('When it is the one of another project, Then it is not commented', async () => {
      vi.stubEnv('CI_MERGE_REQUEST_PROJECT_PATH', 'group/other')

      expect(await detectPullRequest({
        config: config(),
        sha: 'abc123',
      })).toMatchObject({ number: 1609 })
    })
  })

  describe('When a GitHub Actions run is started by the merge of a pull request (pull_request: closed)', () => {
    let dir: string

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'relizy-pr-event-'))
      vi.stubEnv('GITHUB_ACTIONS', 'true')
      vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')
      vi.stubEnv('GITHUB_REPOSITORY', 'user/repo')
    })

    afterEach(() => {
      vi.unstubAllEnvs()
      rmSync(dir, { recursive: true, force: true })
    })

    function useEvent(event: unknown) {
      const path = join(dir, 'event.json')
      writeFileSync(path, JSON.stringify(event))
      vi.stubEnv('GITHUB_EVENT_PATH', path)
    }

    const config = githubConfig

    it('Then comments the merged pull request of the event, without API call', async () => {
      useEvent({
        action: 'closed',
        pull_request: { number: 42, merged: true, html_url: 'https://github.com/user/repo/pull/42' },
      })

      const result = await detectPullRequest({
        config: config(),
        sha: 'abc123',
      })

      expect(fetch).not.toHaveBeenCalled()
      expect(result).toEqual({
        number: 42,
        url: 'https://github.com/user/repo/pull/42',
        provider: 'github',
        ofCommit: true,
      })
    })

    it('Then a pull request closed without merge is not used', async () => {
      useEvent({
        action: 'closed',
        pull_request: { number: 42, merged: false, html_url: 'https://github.com/user/repo/pull/42' },
      })
      vi.mocked(runGitSync).mockReturnValue('feature')
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      expect(await detectPullRequest({
        config: config(),
        sha: 'abc123',
      })).toBeNull()
    })
  })

  describe('When CLI override --pr-number is provided', () => {
    it('Then returns GitHub PR info with override number', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
      })

      const result = await detectPullRequest({ config, prNumber: 99 })

      expect(result).toEqual({
        number: 99,
        url: 'https://github.com/user/repo/pull/99',
        provider: 'github',
      })
    })

    it('Then returns GitLab MR info with override number', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'gitlab',
          domain: 'gitlab.com',
          repo: 'user/repo',
        },
      })

      const result = await detectPullRequest({ config, prNumber: 55 })

      expect(result).toEqual({
        number: 55,
        url: 'https://gitlab.com/user/repo/-/merge_requests/55',
        provider: 'gitlab',
      })
    })

    it('Then does not call any API', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
      })

      await detectPullRequest({ config, prNumber: 1 })

      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('When detecting GitHub PR automatically', () => {
    it('Then queries GitHub API and returns PR info', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: 'gh-token',
        },
      })
      vi.mocked(runGitSync).mockReturnValue('feature/my-branch')
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { number: 42, html_url: 'https://github.com/user/repo/pull/42' },
        ]),
      } as Response)

      const result = await detectPullRequest({ config })

      expect(result).toEqual({
        number: 42,
        url: 'https://github.com/user/repo/pull/42',
        provider: 'github',
      })
    })

    it('Then returns null when no token is available', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: undefined,
        },
      })
      vi.mocked(runGitSync).mockReturnValue('main')

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
    })
  })

  describe('When detecting GitLab MR automatically', () => {
    it('Then queries GitLab API and returns MR info', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'gitlab',
          domain: 'gitlab.com',
          repo: 'user/repo',
        },
        tokens: {
          gitlab: 'gl-token',
        },
      })
      vi.mocked(runGitSync).mockReturnValue('feature/my-branch')
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([
          { iid: 7, web_url: 'https://gitlab.com/user/repo/-/merge_requests/7' },
        ]),
      } as Response)

      const result = await detectPullRequest({ config })

      expect(result).toEqual({
        number: 7,
        url: 'https://gitlab.com/user/repo/-/merge_requests/7',
        provider: 'gitlab',
      })
    })

    it('Then returns null when no token is available', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'gitlab',
          domain: 'gitlab.com',
          repo: 'user/repo',
        },
        tokens: {
          gitlab: undefined,
        },
      })
      vi.mocked(runGitSync).mockReturnValue('main')

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
    })
  })

  describe('When no PR/MR is found', () => {
    it('Then returns null', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: 'token',
        },
      })
      vi.mocked(runGitSync).mockReturnValue('feature/no-pr')
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      } as Response)

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
    })
  })

  describe('When provider cannot be detected', () => {
    it('Then returns null', async () => {
      const config = createMockConfig({
        repo: undefined,
      })
      // Mock detectGitProvider to return null
      vi.mocked(runGitSync).mockImplementation((args) => {
        if (args.includes('get-url')) {
          throw new Error('Not a git repository')
        }
        return ''
      })

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
    })
  })

  describe('When in detached HEAD state', () => {
    it('Then returns null', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: 'token',
        },
      })
      vi.mocked(runGitSync).mockReturnValue('HEAD')

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('When no repo config is available', () => {
    it('Then returns null', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
        },
      })

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
    })
  })

  describe('When provider is unsupported for PR detection', () => {
    it('Then returns null for bitbucket', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'bitbucket',
          domain: 'bitbucket.org',
          repo: 'user/repo',
        },
        tokens: {
          github: 'token',
        },
      })
      vi.mocked(runGitSync).mockReturnValue('main')

      const result = await detectPullRequest({ config })

      expect(result).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    })
  })
})

describe('Given a pull request that cannot be looked for', () => {
  const config = (repo: object, tokens: object) => createMockConfig({ repo, tokens } as any)
  const github = { provider: 'github', domain: 'github.com', repo: 'user/repo' }
  const gitlab = { provider: 'gitlab', domain: 'gitlab.com', repo: 'user/repo' }

  beforeEach(() => {
    vi.mocked(fetch).mockReset()
    vi.mocked(runGitSync).mockReturnValue('main')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    [
      'without token',
      github,
      {},
      /^no GitHub token: set /,
    ],
    [
      'on Bitbucket',
      { provider: 'bitbucket', domain: 'bitbucket.org', repo: 'user/repo' },
      { github: 'token' },
      /^the comments are not supported on bitbucket$/,
    ],
    [
      'without repository',
      { provider: 'github' },
      { github: 'token' },
      /^no repository found/,
    ],
  ])('Then tells why %s', async (_, repo, tokens, reason) => {
    expect(await detectPullRequestWithReason({
      config: config(repo, tokens),
    })).toEqual({
      pr: null,
      reason: expect.stringMatching(reason),
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('Then tells the job token of GitLab cannot', async () => {
    vi.stubEnv('CI_JOB_TOKEN', 'job-token')

    expect(await detectPullRequestWithReason({
      config: config(gitlab, { gitlab: 'job-token' }),
    })).toEqual({
      pr: null,
      reason: expect.stringContaining('CI_JOB_TOKEN'),
    })
  })

  it.each([
    [
      'GitHub',
      github,
      { github: 'expired' },
    ],
    [
      'GitLab',
      gitlab,
      { gitlab: 'expired' },
    ],
  ])('Then tells %s refused the token, not that there is none', async (name, repo, tokens) => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 401,
      text: () => Promise.resolve('Bad credentials'),
    } as Response)

    expect(await detectPullRequestWithReason({
      config: config(repo, tokens),
      sha: 'abc',
    })).toEqual({ pr: null, reason: `the pull requests could not be read on ${name} (see the warnings)` })
  })

  it('Then gives no reason when there is just none', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    } as Response)

    expect(await detectPullRequestWithReason({
      config: config(github, { github: 'token' }),
      sha: 'abc',
    })).toEqual({ pr: null })
  })
})

describe('Given PR_COMMENT_MARKER constant', () => {
  it('Then is an HTML comment for identification', () => {
    expect(PR_COMMENT_MARKER).toContain('<!--')
    expect(PR_COMMENT_MARKER).toContain('relizy')
  })
})

async function postPrComment(options: Parameters<typeof postPrCommentWithReason>[0]) {
  return (await postPrCommentWithReason(options)).posted
}

describe('Given postPrComment function', () => {
  const githubPr: PullRequestInfo = {
    number: 42,
    url: 'https://github.com/user/repo/pull/42',
    provider: 'github',
  }

  const commentBody = '## Release\n\n<!-- relizy-pr-comment -->\nSome content'

  function createGitHubConfig(mode: 'append' | 'update' | 'recreate' = 'append') {
    return createMockConfig({
      repo: {
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      },
      tokens: {
        github: 'test-token',
      },
      prComment: {
        mode,
      },
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('When the GitLab token is the job token of the CI job', () => {
    it('Then it does not comment, and tells which token to set', async () => {
      vi.stubEnv('CI_JOB_TOKEN', 'job-token')
      const config = createMockConfig({
        repo: { provider: 'gitlab', domain: 'gitlab.com', repo: 'user/repo' },
        tokens: { gitlab: 'job-token' },
      })

      try {
        const outcome = await postPrCommentWithReason({
          config,
          pr: { number: 7, url: 'https://gitlab.com/user/repo/-/merge_requests/7', provider: 'gitlab' },
          body: commentBody,
        })

        expect(outcome).toEqual({
          posted: false,
          reason: expect.stringContaining('(CI_JOB_TOKEN) cannot comment a merge request'),
        })
      }
      finally {
        vi.unstubAllEnvs()
      }

      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('When mode is append', () => {
    it('Then creates a new comment via POST', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      } as Response)

      const config = createGitHubConfig('append')

      await postPrComment({ config, pr: githubPr, body: commentBody })

      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/user/repo/issues/42/comments',
        expect.objectContaining({
          method: 'POST',
          headers: {
            'Authorization': 'Bearer test-token',
            'Accept': 'application/vnd.github.v3+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ body: commentBody }),
        }),
      )
    })

    it('Then logs success message', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      } as Response)
      const loggerSpy = vi.spyOn(logger, 'success')

      const config = createGitHubConfig('append')

      await postPrComment({ config, pr: githubPr, body: commentBody })

      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('PR #42'))
    })
  })

  describe('When mode is update and existing comment is found', () => {
    it('Then updates existing comment via PATCH', async () => {
      vi.mocked(fetch)
        // First call: list comments to find existing
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { id: 100, body: 'unrelated comment' },
            { id: 200, body: `Some text\n${PR_COMMENT_MARKER}\nOld content` },
          ]),
        } as Response)
        // Second call: update existing comment
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 200 }),
        } as Response)

      const config = createGitHubConfig('update')

      await postPrComment({ config, pr: githubPr, body: commentBody })

      // Should list comments first
      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/user/repo/issues/42/comments?per_page=100',
        expect.objectContaining({
          method: 'GET',
        }),
      )

      // Should PATCH the found comment
      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/user/repo/issues/comments/200',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ body: commentBody }),
        }),
      )
    })
  })

  describe('When mode is recreate and existing comment is found', () => {
    function mockResponses(createOk = true) {
      vi.mocked(fetch)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { id: 100, body: 'unrelated comment' },
            { id: 200, body: `Some text\n${PR_COMMENT_MARKER}\nOld content` },
          ]),
        } as Response)
        .mockResolvedValueOnce({
          ok: createOk,
          json: () => Promise.resolve({ id: 300 }),
          text: () => Promise.resolve('Forbidden'),
        } as Response)
      if (createOk) {
        vi.mocked(fetch).mockResolvedValueOnce({ ok: true } as Response)
      }
    }

    it('Then posts a new comment, then deletes the previous one', async () => {
      mockResponses()

      const result = await postPrComment({
        config: createGitHubConfig('recreate'),
        pr: githubPr,
        body: commentBody,
      })

      expect(result).toBe(true)
      expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
        ['https://api.github.com/repos/user/repo/issues/42/comments?per_page=100', 'GET'],
        ['https://api.github.com/repos/user/repo/issues/42/comments', 'POST'],
        ['https://api.github.com/repos/user/repo/issues/comments/200', 'DELETE'],
      ])
    })

    it('Then keeps the previous comment when the new one fails to post', async () => {
      mockResponses(false)

      const result = await postPrComment({
        config: createGitHubConfig('recreate'),
        pr: githubPr,
        body: commentBody,
      })

      expect(result).toBe(false)
      expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }))
    })
  })

  describe('When mode is recreate and no existing comment is found', () => {
    it('Then posts a new comment and deletes nothing', async () => {
      vi.mocked(fetch)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { id: 100, body: 'unrelated comment' },
          ]),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 300 }),
        } as Response)

      const result = await postPrComment({
        config: createGitHubConfig('recreate'),
        pr: githubPr,
        body: commentBody,
      })

      expect(result).toBe(true)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'DELETE' }))
    })
  })

  describe('When the pull request has a merge preview and a comment of a canary', () => {
    const comments = [
      { id: 100, body: `${PR_COMMENT_MARKER}\nCanary` },
      { id: 200, body: `${MERGE_PREVIEW_MARKER}\nIf you merge` },
    ]

    function mockComments() {
      vi.mocked(fetch)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(comments),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({}),
        } as Response)
    }

    it('Then the merge preview updates its own comment, even in append mode', async () => {
      mockComments()

      await postPrComment({
        config: createGitHubConfig('append'),
        pr: githubPr,
        body: `${MERGE_PREVIEW_MARKER}\nNew preview`,
        marker: MERGE_PREVIEW_MARKER,
      })

      expect(fetch).toHaveBeenLastCalledWith('https://api.github.com/repos/user/repo/issues/comments/200', expect.objectContaining({ method: 'PATCH' }))
    })

    it('Then the release of the open pull request (canary) updates the comment of the canary', async () => {
      mockComments()

      await postPrComment({
        config: createGitHubConfig('update'),
        pr: githubPr,
        body: commentBody,
      })

      expect(fetch).toHaveBeenLastCalledWith('https://api.github.com/repos/user/repo/issues/comments/100', expect.objectContaining({ method: 'PATCH' }))
    })

    it('Then the release of the merge rewrites the merge preview', async () => {
      mockComments()

      await postPrComment({
        config: createGitHubConfig('update'),
        pr: { ...githubPr, ofCommit: true },
        body: commentBody,
      })

      expect(fetch).toHaveBeenLastCalledWith('https://api.github.com/repos/user/repo/issues/comments/200', expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ body: commentBody }),
      }))
    })

    it('Then the merge preview posts its comment again and deletes its previous one in recreate mode', async () => {
      mockComments()
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true } as Response)

      await postPrComment({
        config: createGitHubConfig('recreate'),
        pr: githubPr,
        body: `${MERGE_PREVIEW_MARKER}\nNew preview`,
        marker: MERGE_PREVIEW_MARKER,
      })

      expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
        ['https://api.github.com/repos/user/repo/issues/42/comments?per_page=100', 'GET'],
        ['https://api.github.com/repos/user/repo/issues/42/comments', 'POST'],
        ['https://api.github.com/repos/user/repo/issues/comments/200', 'DELETE'],
      ])
    })

    it('Then the release of the merge replaces the merge preview in recreate mode', async () => {
      mockComments()
      vi.mocked(fetch).mockResolvedValueOnce({ ok: true } as Response)

      await postPrComment({
        config: createGitHubConfig('recreate'),
        pr: { ...githubPr, ofCommit: true },
        body: commentBody,
      })

      expect(fetch).toHaveBeenLastCalledWith('https://api.github.com/repos/user/repo/issues/comments/200', expect.objectContaining({ method: 'DELETE' }))
    })
  })

  describe('When mode is update and no existing comment is found', () => {
    it('Then creates a new comment via POST', async () => {
      vi.mocked(fetch)
        // First call: list comments - none match marker
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { id: 100, body: 'unrelated comment' },
          ]),
        } as Response)
        // Second call: create new comment
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 300 }),
        } as Response)

      const config = createGitHubConfig('update')

      await postPrComment({ config, pr: githubPr, body: commentBody })

      // Should POST a new comment (second call)
      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/user/repo/issues/42/comments',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ body: commentBody }),
        }),
      )
    })
  })

  describe('When GitHub API returns an error on comment creation', () => {
    it('Then logs warning and does not throw', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve('Forbidden'),
      } as Response)
      const loggerSpy = vi.spyOn(logger, 'warn')

      const config = createGitHubConfig('append')

      await expect(
        postPrComment({ config, pr: githubPr, body: commentBody }),
      ).resolves.not.toThrow()

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to post PR comment'),
      )
    })
  })

  describe('When GitHub API returns an error on listing comments in update mode', () => {
    it('Then logs warning and does not throw', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Internal Server Error'),
      } as Response)
      const loggerSpy = vi.spyOn(logger, 'warn')

      const config = createGitHubConfig('update')

      await expect(
        postPrComment({ config, pr: githubPr, body: commentBody }),
      ).resolves.not.toThrow()

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to post PR comment'),
      )
    })
  })

  describe('When no token is available', () => {
    it('Then tells why, without posting', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: undefined,
        },
        prComment: {
          mode: 'append',
        },
      })

      const outcome = await postPrCommentWithReason({ config, pr: githubPr, body: commentBody })

      expect(fetch).not.toHaveBeenCalled()
      expect(outcome).toEqual({
        posted: false,
        reason: expect.stringContaining('token'),
      })
    })
  })

  describe('When no repo is configured', () => {
    it('Then tells why', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: undefined as any,
        },
        tokens: {
          github: 'test-token',
        },
        prComment: {
          mode: 'append',
        },
      })

      const outcome = await postPrCommentWithReason({ config, pr: githubPr, body: commentBody })
      expect(fetch).not.toHaveBeenCalled()
      expect(outcome).toEqual({
        posted: false,
        reason: expect.stringContaining('repository'),
      })
    })
  })

  describe('When provider is gitlab', () => {
    it('Then posts comment via GitLab API', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      } as Response)

      const config = createMockConfig({
        repo: {
          provider: 'gitlab',
          domain: 'gitlab.com',
          repo: 'user/repo',
        },
        tokens: {
          gitlab: 'test-token',
        },
        prComment: {
          mode: 'append',
        },
      })

      const gitlabMr: PullRequestInfo = {
        number: 10,
        url: 'https://gitlab.com/user/repo/-/merge_requests/10',
        provider: 'gitlab',
      }

      const result = await postPrComment({ config, pr: gitlabMr, body: commentBody })

      expect(result).toBe(true)
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('merge_requests/10/notes'),
        expect.objectContaining({ method: 'POST' }),
      )
    })
  })

  describe('When provider is gitlab and mode is recreate', () => {
    it('Then posts a new note, then deletes the previous one', async () => {
      vi.mocked(fetch)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { id: 55, body: `${PR_COMMENT_MARKER}\nOld content` },
          ]),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 56 }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
        } as Response)

      const config = createMockConfig({
        repo: { provider: 'gitlab', domain: 'gitlab.com', repo: 'user/repo' },
        tokens: { gitlab: 'test-token' },
        prComment: { mode: 'recreate' },
      })

      const result = await postPrComment({
        config,
        pr: { number: 10, url: 'https://gitlab.com/user/repo/-/merge_requests/10', provider: 'gitlab' },
        body: commentBody,
      })

      expect(result).toBe(true)
      expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
        ['https://gitlab.com/api/v4/projects/user%2Frepo/merge_requests/10/notes?per_page=100', 'GET'],
        ['https://gitlab.com/api/v4/projects/user%2Frepo/merge_requests/10/notes', 'POST'],
        ['https://gitlab.com/api/v4/projects/user%2Frepo/merge_requests/10/notes/55', 'DELETE'],
      ])
    })
  })

  describe('When provider is unsupported', () => {
    it('Then tells why', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'bitbucket' as any,
          domain: 'bitbucket.org',
          repo: 'user/repo',
        },
        prComment: {
          mode: 'append',
        },
      })

      const pr: PullRequestInfo = {
        number: 1,
        url: 'https://bitbucket.org/user/repo/pull-requests/1',
        provider: 'bitbucket' as any,
      }

      const outcome = await postPrCommentWithReason({ config, pr, body: commentBody })
      expect(outcome).toEqual({
        posted: false,
        reason: expect.stringContaining('not supported'),
      })
    })
  })

  describe('When fetch throws an error', () => {
    it('Then catches error and returns false', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Network error'))
      const loggerSpy = vi.spyOn(logger, 'warn')

      const config = createGitHubConfig('append')

      const result = await postPrComment({ config, pr: githubPr, body: commentBody })

      expect(result).toBe(false)
      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to post PR comment'))
    })
  })

  describe('When using custom GitHub Enterprise domain', () => {
    it('Then uses the Enterprise API base URL', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ id: 1 }),
      } as Response)

      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.enterprise.com',
          repo: 'user/repo',
        },
        tokens: {
          github: 'test-token',
        },
        prComment: {
          mode: 'append',
        },
      })

      await postPrComment({ config, pr: githubPr, body: commentBody })

      expect(fetch).toHaveBeenCalledWith(
        'https://github.enterprise.com/api/v3/repos/user/repo/issues/42/comments',
        expect.anything(),
      )
    })
  })
})
