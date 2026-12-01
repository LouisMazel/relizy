import type { PullRequestInfo } from '../../core/pr-comment'
import type { ReleaseReport } from '../../core/release-report'
import { logger } from '@maz-ui/node'
import { getCurrentGitBranch } from '@relizy/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureCliOutput } from '../../../tests/cli-output'
import { createMockConfig } from '../../../tests/mocks'
import { detectPullRequestWithReason, formatReleaseReportMarkdown, loadRelizyConfig, postPrCommentWithReason, readPackageJson, readPackages } from '../../core'
import { buildCommentBody, prComment, tryPostPrComment } from '../pr-comment'

vi.mock('@relizy/core', async importActual => ({
  ...await importActual<typeof import('@relizy/core')>(),
  getCurrentGitBranch: vi.fn(),
}))

vi.mock('../../core', async () => {
  const actual = await vi.importActual<typeof import('../../core')>('../../core/packages')
  const groupsActual = await vi.importActual<typeof import('../../core')>('../../core/groups')
  const overviewActual = await vi.importActual<typeof import('../../core')>('../../core/release-overview')
  return {
    ...await vi.importActual<typeof import('../../core/release-ui')>('../../core/release-ui'),
    ...await vi.importActual<typeof import('../../core/errors')>('../../core/errors'),
    formatReleaseReportMarkdown: (await vi.importActual<typeof import('../../core/release-report')>('../../core/release-report')).formatReleaseReportMarkdown,
    getReleaseOverview: overviewActual.getReleaseOverview,
    withoutPrivatePackages: overviewActual.withoutPrivatePackages,
    getMonorepoPackagePatterns: groupsActual.getMonorepoPackagePatterns,
    getPrivatePackagesMode: (await vi.importActual<typeof import('../../core/repo')>('../../core/repo')).getPrivatePackagesMode,
    hasRepositoryVersion: groupsActual.hasRepositoryVersion,
    loadRelizyConfig: vi.fn(),
    getKnownReleaseVersions: vi.fn(),
    isPrereleaseOnlyRelease: vi.fn(() => false),
    detectPullRequestWithReason: vi.fn(),
    postPrCommentWithReason: vi.fn(),
    readPackageJson: vi.fn(),
    readPackages: vi.fn(),
    PR_COMMENT_MARKER: '<!-- relizy-pr-comment -->',
    // Use the real collectPackageBumps so the package table renders in tests
    collectPackageBumps: actual.collectPackageBumps,
  }
})

describe('Given prComment command', () => {
  const mockPr: PullRequestInfo = {
    number: 42,
    url: 'https://github.com/user/repo/pull/42',
    provider: 'github',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    const config = createMockConfig({
      repo: {
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      },
      tokens: {
        github: 'test-token',
      },
      prComment: {
        mode: 'append',
      },
    })
    vi.mocked(loadRelizyConfig).mockResolvedValue(config)
    vi.mocked(getCurrentGitBranch).mockReturnValue('feature-branch')
    vi.mocked(readPackageJson).mockReturnValue({
      name: 'test-project',
      version: '1.2.3',
      path: '/root',
      private: false,
    })
    vi.mocked(readPackages).mockReturnValue([
      {
        name: 'pkg-a',
        version: '1.2.3',
        path: '/packages/pkg-a',
        private: false,
      },
      {
        name: 'pkg-b',
        version: '1.2.3',
        path: '/packages/pkg-b',
        private: false,
      },
    ])
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: mockPr })
    vi.mocked(postPrCommentWithReason).mockResolvedValue({ posted: false })
  })

  describe('When running standalone (no releaseContext)', () => {
    it('Then loads config', async () => {
      await prComment({})

      expect(loadRelizyConfig).toHaveBeenCalled()
    })

    it('Then reads root package.json', async () => {
      await prComment({})

      expect(readPackageJson).toHaveBeenCalled()
    })

    it('Then reads workspace packages', async () => {
      await prComment({})

      expect(readPackages).toHaveBeenCalled()
    })

    it('Then gives prCommentMode to the config as prComment.mode', async () => {
      await prComment({ prCommentMode: 'recreate' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(expect.objectContaining({
        overrides: expect.objectContaining({
          prComment: { mode: 'recreate' },
        }),
      }))
    })

    it('Then does not reload config when config is passed directly', async () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
      })

      await prComment({
        config,
        releaseContext: {
          status: 'success',
          bumpResult: { bumped: true, bumpedPackages: [], newVersion: '1.0.0' },
        },
      })

      expect(loadRelizyConfig).not.toHaveBeenCalled()
    })
  })

  describe('When PR is detected and posting', () => {
    it('Then detects PR and posts comment', async () => {
      await prComment({})

      expect(detectPullRequestWithReason).toHaveBeenCalled()
      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          pr: mockPr,
          body: expect.stringContaining('relizy-pr-comment'),
        }),
      )
    })

    it('Then includes package information in comment body', async () => {
      await prComment({})

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('pkg-a'),
        }),
      )
      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('pkg-b'),
        }),
      )
    })

    it('Then includes root version in comment body', async () => {
      await prComment({})

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('1.2.3'),
        }),
      )
    })

    it('Then includes Release published header', async () => {
      await prComment({})

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Release published'),
        }),
      )
    })
  })

  describe('When the workspace contains private packages', () => {
    it('Then excludes private packages from the standalone-mode comment body', async () => {
      vi.mocked(readPackages).mockReturnValue([
        {
          name: '@scope/public',
          version: '1.2.3',
          path: '/packages/public',
          private: false,
        },
        {
          name: '@scope/private',
          version: '1.2.3',
          path: '/packages/private',
          private: true,
        },
      ])

      await prComment({})

      const lastCall = vi.mocked(postPrCommentWithReason).mock.calls.at(-1)
      expect(lastCall?.[0].body).toContain('@scope/public')
      expect(lastCall?.[0].body).not.toContain('@scope/private')
    })

    it('Then excludes private packages from the release-context comment body', async () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
        repo: { provider: 'github', domain: 'github.com', repo: 'user/repo' },
      })
      const bumpResult = {
        bumped: true as const,
        newVersion: '1.0.0',
        bumpedPackages: [
          {
            name: '@scope/public',
            version: '1.0.0',
            newVersion: '1.1.0',
            oldVersion: '1.0.0',
            path: '/pub',
            private: false,
            commits: [],
            dependencies: [],
            fromTag: 'v0',
          },
          {
            name: '@scope/private',
            version: '1.0.0',
            newVersion: '1.1.0',
            oldVersion: '1.0.0',
            path: '/priv',
            private: true,
            commits: [],
            dependencies: [],
            fromTag: 'v0',
          },
        ],
      }

      await prComment({
        config,
        releaseContext: { status: 'success', bumpResult: bumpResult as any },
      })

      const lastCall = vi.mocked(postPrCommentWithReason).mock.calls.at(-1)
      expect(lastCall?.[0].body).toContain('@scope/public')
      expect(lastCall?.[0].body).not.toContain('@scope/private')
    })
  })

  describe('When --pr-number override is provided', () => {
    it('Then passes prNumber to detectPullRequestWithReason', async () => {
      await prComment({ prNumber: 99 })

      expect(detectPullRequestWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          prNumber: 99,
        }),
      )
    })
  })

  describe('When in dry-run mode', () => {
    it('Then displays comment preview without posting', async () => {
      const loggerSpy = vi.spyOn(logger, 'box')

      await prComment({ dryRun: true })

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('[dry-run] PR comment'),
      )
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('#42'),
      )
      expect(postPrCommentWithReason).not.toHaveBeenCalled()
    })

    it.each([
      ['detected PR number', 'PR: #42'],
      ['mode', 'Mode: append'],
      ['status', 'Status: success'],
    ])('Then shows %s in preview', async (_label, expected) => {
      const loggerSpy = vi.spyOn(logger, 'box')

      await prComment({ dryRun: true })

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining(expected),
      )
    })

    it('Then shows "Not detected" when no PR is found', async () => {
      vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: null })
      const loggerSpy = vi.spyOn(logger, 'box')

      const posted = await prComment({ dryRun: true })

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('Not detected'),
      )
      expect(posted).toBe(false)
    })
  })

  describe('When no PR is detected', () => {
    it('Then logs warning and does not post', async () => {
      vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: null })
      const loggerSpy = vi.spyOn(logger, 'warn')

      await prComment({})

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('No PR/MR detected'),
      )
      expect(postPrCommentWithReason).not.toHaveBeenCalled()
    })
  })

  describe('When prComment.mode is update', () => {
    it('Then passes config with update mode', async () => {
      const config = createMockConfig({
        repo: {
          provider: 'github',
          domain: 'github.com',
          repo: 'user/repo',
        },
        tokens: {
          github: 'test-token',
        },
        prComment: {
          mode: 'update',
        },
      })
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await prComment({})

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            prComment: expect.objectContaining({
              mode: 'update',
            }),
          }),
        }),
      )
    })
  })

  describe('When root package.json cannot be read', () => {
    it('Then throws an error in standalone mode', async () => {
      vi.mocked(readPackageJson).mockReturnValue(undefined)

      await expect(prComment({})).rejects.toThrow('Failed to read root package.json')
    })

    it('Then does not throw when releaseContext is provided', async () => {
      vi.mocked(readPackageJson).mockReturnValue(undefined)

      await expect(prComment({
        releaseContext: { status: 'no-release' },
      })).resolves.not.toThrow()
    })
  })

  describe('When no workspace packages exist (standalone)', () => {
    it('Then posts comment with only root version', async () => {
      vi.mocked(readPackages).mockReturnValue([])

      await prComment({})

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('1.2.3'),
        }),
      )
    })
  })

  describe('When releaseContext is provided', () => {
    it('Then does not read packages from disk', async () => {
      await prComment({
        releaseContext: {
          status: 'success',
          bumpResult: { bumped: true, bumpedPackages: [], newVersion: '2.0.0' },
        },
      })

      expect(readPackageJson).not.toHaveBeenCalled()
      expect(readPackages).not.toHaveBeenCalled()
    })

    it('Then the pull request merged by the release gets what it released: versions, tags, links, install, versions awaiting approval', async () => {
      const report: ReleaseReport = {
        status: 'released',
        released: true,
        dryRun: false,
        canary: false,
        release: {
          projectName: 'acme',
          groups: [
            {
              name: '',
              title: 'acme',
              versionMode: 'selective',
              version: '2.0.0',
              oldVersion: '1.4.0',
              tag: 'v2.0.0',
              packages: [
                {
                  name: '@acme/core',
                  oldVersion: '1.4.0',
                  newVersion: '2.0.0',
                  tag: 'v2.0.0',
                  private: false,
                },
                {
                  name: '@acme/ui',
                  oldVersion: '1.4.0',
                  newVersion: '2.0.0',
                  tag: 'v2.0.0',
                  private: false,
                },
              ],
            },
          ],
        },
        version: '2.0.0',
        tags: ['v2.0.0'],
        steps: [
          {
            name: 'publish',
            status: 'done',
            detail: '2 packages',
            links: [
              { label: '@acme/core@2.0.0', url: 'https://www.npmjs.com/package/@acme/core/v/2.0.0' },
            ],
          },
          {
            name: 'providerRelease',
            status: 'done',
            links: [
              { label: 'v2.0.0', url: 'https://github.com/user/repo/releases/tag/v2.0.0' },
            ],
          },
        ],
        publish: {
          tags: ['latest'],
          registries: ['registry.npmjs.org'],
          install: 'pnpm add @acme/core@2.0.0',
          staged: [
            {
              name: '@acme/core',
              version: '2.0.0',
              tag: 'latest',
              registry: 'https://registry.npmjs.org/',
              stageId: 'a1',
              approved: true,
            },
            {
              name: '@acme/ui',
              version: '2.0.0',
              tag: 'latest',
              registry: 'https://registry.npmjs.org/',
              stageId: 'b2',
            },
          ],
        },
      }

      await prComment({
        releaseContext: { status: 'success', report },
      })

      const { body } = vi.mocked(postPrCommentWithReason).mock.calls[0]![0]
      expect(body).toContain('`1.4.0` → `2.0.0`')
      expect(body).toContain('v2.0.0')
      expect(body).toContain('https://www.npmjs.com/package/@acme/core/v/2.0.0')
      expect(body).toContain('https://github.com/user/repo/releases/tag/v2.0.0')
      expect(body).toContain('pnpm add @acme/core@2.0.0')
      expect(body).toContain('@acme/ui@2.0.0, not installable until approved: relizy stage approve --all')
      expect(body).not.toContain('@acme/core@2.0.0, not installable')
    })

    it('Then posts no-release comment', async () => {
      await prComment({
        releaseContext: { status: 'no-release' },
      })

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('no new version'),
        }),
      )
    })

    it('Then posts failed comment with error', async () => {
      await prComment({
        releaseContext: { status: 'failed', error: 'Publish timed out' },
      })

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Release failed'),
        }),
      )
      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Publish timed out'),
        }),
      )
    })

    it('Then posts success comment with bumpResult', async () => {
      await prComment({
        releaseContext: {
          status: 'success',
          bumpResult: {
            bumped: true,
            newVersion: '2.0.0',
            oldVersion: '1.0.0',
            bumpedPackages: [
              {
                name: 'pkg-a',
                oldVersion: '1.0.0',
                newVersion: '2.0.0',
                version: '2.0.0',
                path: '/a',
                private: false,
                fromTag: '',
                commits: [],
                dependencies: [],
              },
            ],
          },
          tags: ['v2.0.0'],
        },
      })

      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Release published'),
        }),
      )
      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('v2.0.0'),
        }),
      )
      expect(postPrCommentWithReason).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`1.0.0` → `2.0.0`'),
        }),
      )
    })
  })
})

describe('Given buildCommentBody', () => {
  const baseParams = {
    config: createMockConfig({
      prComment: { mode: 'append' },
    }),
    branch: 'main',
    date: '2026-02-22 14:30 UTC',
  }

  describe('When status is success', () => {
    it('Then generates success header', () => {
      const body = buildCommentBody({
        ...baseParams,
        rootVersion: '1.0.0',
      })

      expect(body).toContain('Release published')
      expect(body).toContain('1.0.0')
      expect(body).toContain('relizy-pr-comment')
    })

    it('Then includes install commands with packageManager', () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
        publish: { packageManager: 'pnpm' },
        projectName: 'my-lib',
      })
      const body = buildCommentBody({
        ...baseParams,
        config,
        rootVersion: '1.0.0',
      })

      expect(body).toContain('pnpm add my-lib@1.0.0')
    })

    it('Then includes dist-tag install variant', () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
        publish: { packageManager: 'pnpm', tag: 'beta' },
        projectName: 'my-lib',
      })
      const body = buildCommentBody({
        ...baseParams,
        config,
        rootVersion: '1.0.0',
      })

      expect(body).toContain('pnpm add my-lib@1.0.0')
      expect(body).toContain('pnpm add my-lib@beta')
      expect(body).toContain('`beta` dist-tag')
    })

    it('Then includes bumped packages table with old→new', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: {
          status: 'success',
          bumpResult: {
            bumped: true,
            newVersion: '2.0.0',
            oldVersion: '1.0.0',
            bumpedPackages: [
              {
                name: 'pkg-a',
                oldVersion: '1.0.0',
                newVersion: '2.0.0',
                version: '2.0.0',
                path: '/a',
                private: false,
                fromTag: '',
                commits: [],
                dependencies: [],
              },
            ],
          },
          tags: ['v2.0.0'],
        },
      })

      expect(body).toContain('`1.0.0` → `2.0.0`')
      expect(body).toContain('pkg-a')
      expect(body).toContain('v2.0.0')
    })

    it('Then a graduation shows the last stable version (from fromTag), not the package.json beta', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: {
          status: 'success',
          bumpResult: {
            bumped: true,
            newVersion: '6.16.0',
            // package.json still holds the last prerelease at bump time
            oldVersion: '6.16.0-beta.5',
            fromTag: 'v6.15.0',
            bumpedPackages: [
              {
                name: 'pkg-a',
                oldVersion: '6.16.0-beta.5',
                newVersion: '6.16.0',
                version: '6.16.0',
                path: '/a',
                private: false,
                fromTag: 'v6.15.0',
                commits: [],
                dependencies: [],
              },
            ],
          },
          tags: ['v6.16.0'],
        },
      })

      // Both the metadata line and the package table must compare against the
      // previous stable release, never the beta.
      expect(body).toContain('`6.15.0` → `6.16.0`')
      expect(body).not.toContain('6.16.0-beta.5')
    })
  })

  describe('When the release is in independent mode with private packages', () => {
    const independentContext = {
      status: 'success' as const,
      bumpResult: {
        bumped: true as const,
        bumpedPackages: [
          {
            name: '@scope/web',
            oldVersion: '0.0.0',
            newVersion: '0.1.0',
            version: '0.1.0',
            path: '/web',
            private: true,
            fromTag: '__NEW_PACKAGE__',
            commits: [],
            dependencies: [],
          },
          {
            name: '@scope/lib',
            oldVersion: '1.0.0',
            newVersion: '1.1.0',
            version: '1.1.0',
            path: '/lib',
            private: false,
            fromTag: '@scope/lib@1.0.0',
            commits: [],
            dependencies: [],
          },
        ],
      },
      tags: ['@scope/web@0.1.0', '@scope/lib@1.1.0'],
    }

    function createIndependentConfig(overrides: Parameters<typeof createMockConfig>[0] = {}) {
      return createMockConfig({
        prComment: { mode: 'append' },
        publish: { packageManager: 'pnpm' },
        projectName: 'my-project',
        monorepo: {
          versionMode: 'independent',
          packages: ['packages/*'],
          privatePackages: 'release',
        },
        ...overrides,
      })
    }

    it('Then omits the global version line since each package has its own', () => {
      const body = buildCommentBody({
        ...baseParams,
        config: createIndependentConfig(),
        releaseContext: independentContext,
      })

      expect(body).not.toContain('**Version**')
      expect(body).not.toContain('unknown')
    })

    it('Then lists private packages in the packages table with privatePackages: release', () => {
      const body = buildCommentBody({
        ...baseParams,
        config: createIndependentConfig(),
        releaseContext: independentContext,
      })

      expect(body).toContain('| `@scope/web` | `0.0.0` → `0.1.0` |')
      expect(body).toContain('| `@scope/lib` | `1.0.0` → `1.1.0` |')
    })

    it('Then only shows install commands for public packages', () => {
      const body = buildCommentBody({
        ...baseParams,
        config: createIndependentConfig(),
        releaseContext: independentContext,
      })

      expect(body).toContain('pnpm add @scope/lib@1.1.0')
      expect(body).not.toContain('pnpm add @scope/web')
    })
  })

  describe('When publishing is disabled', () => {
    it('Then omits the installation section and the dist-tag', () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
        publish: { packageManager: 'pnpm', tag: 'beta' },
        projectName: 'my-lib',
        release: { publish: false },
      })
      const body = buildCommentBody({
        ...baseParams,
        config,
        rootVersion: '1.0.0',
      })

      expect(body).toContain('`1.0.0`')
      expect(body).not.toContain('Installation')
      expect(body).not.toContain('pnpm add')
      expect(body).not.toContain('Dist-tag')
    })
  })

  describe('When every released package is private', () => {
    it('Then does not fall back to an install command for the project name', () => {
      const config = createMockConfig({
        prComment: { mode: 'append' },
        publish: { packageManager: 'pnpm' },
        projectName: 'my-project',
        monorepo: {
          versionMode: 'independent',
          packages: ['packages/*'],
          privatePackages: 'release',
        },
      })
      const body = buildCommentBody({
        ...baseParams,
        config,
        releaseContext: {
          status: 'success',
          bumpResult: {
            bumped: true,
            bumpedPackages: [
              {
                name: '@scope/web',
                oldVersion: '0.0.0',
                newVersion: '0.1.0',
                version: '0.1.0',
                path: '/web',
                private: true,
                fromTag: '__NEW_PACKAGE__',
                commits: [],
                dependencies: [],
              },
            ],
          },
          tags: ['@scope/web@0.1.0'],
        },
      })

      expect(body).toContain('`@scope/web`')
      expect(body).not.toContain('Installation')
      expect(body).not.toContain('my-project@')
    })
  })

  describe('When status is no-release', () => {
    it('Then generates no-release comment', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: { status: 'no-release' },
      })

      expect(body).toContain('no new version')
      expect(body).toContain('main')
      expect(body).toContain('2026-02-22 14:30 UTC')
      expect(body).toContain('relizy-pr-comment')
    })

    it('Then does not include packages or install commands', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: { status: 'no-release' },
      })

      expect(body).not.toContain('Installation')
      expect(body).not.toContain('Packages')
    })
  })

  describe('When status is failed', () => {
    it('Then generates failed comment with error', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: { status: 'failed', error: 'npm publish failed' },
      })

      expect(body).toContain('Release failed')
      expect(body).toContain('npm publish failed')
      expect(body).toContain('relizy-pr-comment')
    })

    it('Then includes date and branch', () => {
      const body = buildCommentBody({
        ...baseParams,
        releaseContext: { status: 'failed', error: 'error' },
      })

      expect(body).toContain('main')
      expect(body).toContain('2026-02-22 14:30 UTC')
    })
  })
})

describe('Given tryPostPrComment function', () => {
  const releaseContext = {
    status: 'success',
    bumpResult: { bumped: true, bumpedPackages: [], newVersion: '2.0.0' },
  } as any

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getCurrentGitBranch).mockReturnValue('feature-branch')
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({
      pr: {
        number: 42,
        url: 'https://github.com/user/repo/pull/42',
        provider: 'github',
      },
    })
    vi.mocked(postPrCommentWithReason).mockResolvedValue({ posted: true })
  })

  describe('When prComment is disabled in config', () => {
    it('Then returns false without attempting to detect a PR', async () => {
      const config = createMockConfig({
        release: { prComment: false },
        prComment: { mode: 'append' },
      })

      const result = await tryPostPrComment({ config, releaseContext, dryRun: false })

      expect(result).toEqual({ posted: false })
      expect(detectPullRequestWithReason).not.toHaveBeenCalled()
    })
  })

  describe('When prComment is enabled', () => {
    it('Then delegates to prComment, forwards prNumber and returns its result', async () => {
      const config = createMockConfig({
        release: { prComment: true },
        prComment: { mode: 'append' },
      })

      const result = await tryPostPrComment({
        config,
        releaseContext,
        prNumber: 7,
        dryRun: false,
      })

      expect(result).toEqual({
        posted: true,
        pr: expect.objectContaining({ number: 42 }),
      })
      expect(detectPullRequestWithReason).toHaveBeenCalledWith(expect.objectContaining({ prNumber: 7 }))
      expect(postPrCommentWithReason).toHaveBeenCalled()
    })
  })

  describe('When the underlying prComment throws', () => {
    it('Then returns why, without throwing', async () => {
      const config = createMockConfig({
        release: { prComment: true },
        prComment: { mode: 'append' },
      })
      vi.mocked(detectPullRequestWithReason).mockRejectedValue(new Error('network down'))

      const result = await tryPostPrComment({ config, releaseContext, dryRun: false })

      expect(result).toEqual({ posted: false, reason: 'network down' })
    })
  })
})

describe('Given buildCommentBody with version groups', () => {
  const nav = {
    name: '@scope/nav',
    oldVersion: '1.2.0',
    newVersion: '2.0.0',
    version: '2.0.0',
    path: '/nav',
    private: false,
    fromTag: '@scope/nav@1.2.0',
    commits: [],
    dependencies: [],
  }
  const components = {
    name: '@scope/components',
    oldVersion: '6.19.1',
    newVersion: '6.20.0',
    version: '6.20.0',
    path: '/components',
    private: false,
    fromTag: 'v6.19.1',
    commits: [],
    dependencies: [],
  }

  function createGroupsConfig() {
    const config = createMockConfig({
      prComment: { mode: 'append' },
      publish: { packageManager: 'pnpm' },
    })
    config.monorepo = {
      groups: [
        {
          name: 'main',
          versionMode: 'selective',
          packages: ['packages/*'],
        },
        {
          name: 'header',
          versionMode: 'independent',
          packages: ['shared/*'],
        },
      ],
    }
    return config
  }

  it('Then shows the version of the selective group and the packages of both groups', () => {
    const body = buildCommentBody({
      config: createGroupsConfig(),
      branch: 'main',
      date: '2026-02-22 14:30 UTC',
      releaseContext: {
        status: 'success',
        tags: ['v6.20.0', '@scope/nav@2.0.0'],
        bumpResult: {
          bumped: true,
          newVersion: '6.20.0',
          fromTag: 'v6.19.1',
          bumpedPackages: [components, nav],
          groups: [
            {
              name: 'main',
              title: 'main',
              versionMode: 'selective',
              bumped: true,
              newVersion: '6.20.0',
              fromTag: 'v6.19.1',
              bumpedPackages: [components],
            },
            {
              name: 'header',
              title: 'header',
              versionMode: 'independent',
              bumped: true,
              bumpedPackages: [nav],
            },
          ],
        },
      },
    })

    expect(body).toContain('**Version**')
    expect(body).toContain('`6.19.1` → `6.20.0`')
    expect(body).toContain([
      '### main `6.20.0` (selective)',
      '',
      '| Package | Version |',
      '| --- | --- |',
      '| `@scope/components` | `6.19.1` → `6.20.0` |',
      '',
      '### header (independent)',
      '',
      '| Package | Version |',
      '| --- | --- |',
      '| `@scope/nav` | `1.2.0` → `2.0.0` |',
    ].join('\n'))
    expect(body).not.toContain('### Packages')
    expect(body).toContain('pnpm add @scope/components@6.20.0')
    expect(body).toContain('pnpm add @scope/nav@2.0.0')
  })

  it('Then titles the tables after the title of the groups, the unified/selective group first, without the private packages', () => {
    const login = { ...nav, name: '@scope/login', private: true }
    const body = buildCommentBody({
      config: createGroupsConfig(),
      branch: 'main',
      date: '2026-02-22 14:30 UTC',
      releaseContext: {
        status: 'success',
        bumpResult: {
          bumped: true,
          newVersion: '6.20.0',
          bumpedPackages: [components, nav, login],
          groups: [
            {
              name: 'header',
              title: 'Header',
              versionMode: 'independent',
              bumped: true,
              bumpedPackages: [nav, login],
            },
            {
              name: 'main',
              title: 'Maz UI',
              versionMode: 'selective',
              bumped: true,
              newVersion: '6.20.0',
              fromTag: 'v6.19.1',
              bumpedPackages: [components],
            },
          ],
        },
      },
    })

    expect(body.indexOf('### Maz UI `6.20.0` (selective)')).toBeLessThan(body.indexOf('### Header (independent)'))
    expect(body).not.toContain('@scope/login')
  })

  it('Then omits the global version when only an independent group is released', () => {
    const body = buildCommentBody({
      config: createGroupsConfig(),
      branch: 'main',
      date: '2026-02-22 14:30 UTC',
      rootVersion: '6.19.1',
      releaseContext: {
        status: 'success',
        tags: ['@scope/nav@2.0.0'],
        bumpResult: {
          bumped: true,
          bumpedPackages: [nav],
          groups: [
            {
              name: 'header',
              title: 'header',
              versionMode: 'independent',
              bumped: true,
              bumpedPackages: [nav],
            },
          ],
        },
      },
    })

    expect(body).not.toContain('**Version**')
    expect(body).toContain('| `@scope/nav` | `1.2.0` → `2.0.0` |')
  })

  it('Then reads the packages of every group in standalone mode', async () => {
    vi.mocked(loadRelizyConfig).mockResolvedValue(createGroupsConfig())
    vi.mocked(getCurrentGitBranch).mockReturnValue('main')
    vi.mocked(readPackageJson).mockReturnValue({
      name: 'root',
      version: '6.20.0',
      path: '/root',
      private: true,
    })
    vi.mocked(readPackages).mockReturnValue([])
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: null })

    await prComment({ dryRun: true })

    expect(readPackages).toHaveBeenCalledWith(expect.objectContaining({
      patterns: ['packages/*', 'shared/*'],
    }))
  })
})

describe('Given the comment of a release', () => {
  it('Then is the summary of the release, after the marker', () => {
    const report: ReleaseReport = {
      status: 'released',
      released: true,
      dryRun: false,
      canary: false,
      release: {
        projectName: 'lib',
        groups: [
          {
            name: '',
            title: 'lib',
            versionMode: 'unified',
            version: '1.1.0',
            oldVersion: '1.0.0',
            tag: 'v1.1.0',
            packages: [
              {
                name: 'lib',
                oldVersion: '1.0.0',
                newVersion: '1.1.0',
                tag: 'v1.1.0',
                private: false,
              },
            ],
          },
        ],
      },
      version: '1.1.0',
      tags: ['v1.1.0'],
      steps: [
        { name: 'publish', status: 'done', detail: 'lib@1.1.0' },
      ],
    }

    const body = buildCommentBody({
      config: createMockConfig({}),
      branch: 'main',
      date: '2026-02-22 14:30 UTC',
      releaseContext: { status: 'success', report },
    })

    expect(body).toBe(`<!-- relizy-pr-comment -->\n\n${formatReleaseReportMarkdown(report, { credit: true })}`)
    expect(body).toContain('| `lib` | `1.0.0` → `1.1.0` |')
  })
})

describe('Given the output of prComment in CI', () => {
  let output: ReturnType<typeof captureCliOutput>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      repo: { provider: 'github', domain: 'github.com', repo: 'user/repo' },
      tokens: { github: 'test-token' },
      prComment: { mode: 'append' },
    }))
    vi.mocked(getCurrentGitBranch).mockReturnValue('feature-branch')
    vi.mocked(readPackageJson).mockReturnValue({
      name: 'test-project',
      version: '1.2.3',
      path: '/root',
      private: false,
    })
    vi.mocked(readPackages).mockReturnValue([])
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({
      pr: { number: 42, url: 'https://github.com/user/repo/pull/42', provider: 'github' },
    })
    vi.mocked(postPrCommentWithReason).mockResolvedValue({ posted: true })
    output = captureCliOutput()
  })

  afterEach(() => {
    output.restore()
  })

  it('Then tells the pull request it commented, with its link', async () => {
    await prComment({})

    expect(output.lines()).toEqual([
      'relizy pr-comment · ci',
      '▸ Commenting the pull request',
      expect.stringMatching(/^✔ Pull request #42 commented {2}\d+ms$/),
      '  https://github.com/user/repo/pull/42',
      expect.stringMatching(/^✔ Commented the pull request #42 {2}\d+ms$/),
    ])
  })

  it('Then tells when there is no pull request to comment', async () => {
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: null })

    await prComment({})

    expect(output.lines().at(-1)).toMatch(/^○ No pull request to comment {2}\d+ms$/)
  })

  it('Then tells why when the pull request could not be looked for', async () => {
    vi.mocked(detectPullRequestWithReason).mockResolvedValue({ pr: null, reason: 'no GitLab token' })

    expect(await prComment({})).toBe(false)

    const lines = output.lines()
    expect(lines).toContainEqual(expect.stringMatching(/^▲ Pull request not commented: no GitLab token {2}\d+ms$/))
    expect(lines.join('\n')).not.toContain('No PR/MR detected')
    expect(lines.join('\n')).not.toContain('No pull request')
  })

  it('Then tells why when the comment is refused', async () => {
    vi.mocked(postPrCommentWithReason).mockResolvedValue({ posted: false, reason: 'the API of GitLab refused the comment' })

    await prComment({})

    expect(output.lines()).toContainEqual(expect.stringMatching(/^▲ Pull request #42 not commented: the API of GitLab refused the comment/))
  })

  it('Then shows the error once', async () => {
    vi.mocked(postPrCommentWithReason).mockRejectedValue(new Error('403 Forbidden'))

    await expect(prComment({})).rejects.toThrow('403 Forbidden')

    expect(output.lines()).toEqual(expect.arrayContaining(['✖ PR comment failed', '  403 Forbidden']))
  })
})
