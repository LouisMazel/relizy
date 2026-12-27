import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { approveStagedVersions, assertBranchUpToDateWithRemote, assertReleaseTagsAvailable, BranchBehindRemoteError, checkGitStatusIfDirty, fetchGitTags, prepareCiRepository, RejectedPushMergeError } from '@relizy/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anyHookContext, createMockConfig, setInteractiveTerminal } from '../../../tests/mocks'
import { createCommitAndTags, executeHook, loadRelizyConfig, pushCommitAndTags, RelizyCancelError, rollbackModifiedFiles } from '../../core'
import { ensurePushAccess } from '../../core/ci'
import { recordAIRewrite } from '../../core/progress'

import { assertVersionsAvailable } from '../../core/published-versions'
import { recordStagedVersion } from '../../core/staging'
import { bump } from '../bump'
import { changelog } from '../changelog'
import { prComment } from '../pr-comment'
import { providerRelease } from '../provider-release'
import { publish, publishSafetyCheck } from '../publish'
import { release } from '../release'
import { social, socialSafetyCheck } from '../social'

// The name of the package.json of the directory of the run, the project of the release
const ROOT_PACKAGE_NAME = (JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { name: string }).name

// The git functions of @relizy/core called by the command
vi.mock('../../core/published-versions', () => ({
  assertVersionsAvailable: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@relizy/core', async importActual => ({
  ...await importActual<typeof import('@relizy/core')>(),
  checkGitStatusIfDirty: vi.fn(),
  fetchGitTags: vi.fn(),
  assertBranchUpToDateWithRemote: vi.fn(),
  assertReleaseTagsAvailable: vi.fn(),
  approveStagedVersions: vi.fn(),
}))
vi.mock('../../core', async () => {
  const actual = await vi.importActual('../../core')
  return {
    ...actual,
    loadRelizyConfig: vi.fn(),
    executeHook: vi.fn(),
    pushCommitAndTags: vi.fn(),
    rollbackModifiedFiles: vi.fn(),
    readPackageJson: vi.fn(),
    createCommitAndTags: vi.fn(),
  }
})
// The git of the summary, without the repository of the tests
vi.mock('../../core/release-facts', async importActual => ({
  ...await importActual<typeof import('../../core/release-facts')>(),
  getReleaseGit: vi.fn(() => Promise.resolve({ branch: 'main', commit: 'a1b2c3d', remote: 'origin/main' })),
}))
vi.mock('../bump', () => ({
  bump: vi.fn(),
}))
vi.mock('../changelog', () => ({
  changelog: vi.fn(),
}))
vi.mock('../publish', () => ({
  publish: vi.fn(),
  publishSafetyCheck: vi.fn(),
}))
vi.mock('../provider-release', async importActual => ({
  describeProviderReleaseResult: (await importActual<typeof import('../provider-release')>()).describeProviderReleaseResult,
  providerRelease: vi.fn(),
  providerReleaseSafetyCheck: vi.fn(),
}))
vi.mock('../social', async importActual => ({
  describeSocialResult: (await importActual<typeof import('../social')>()).describeSocialResult,
  isAnySocialPlatformEnabled: (await importActual<typeof import('../social')>()).isAnySocialPlatformEnabled,
  getSocialStepSkip: (await importActual<typeof import('../social')>()).getSocialStepSkip,
  social: vi.fn(),
  socialSafetyCheck: vi.fn(),
}))
vi.mock('../pr-comment', async (importActual) => {
  const prComment = vi.fn()
  // Test double mirroring the real gate + delegation so the assertions below can
  // keep targeting `prComment`. The real `tryPostPrComment` logic is unit-tested
  // in pr-comment.spec.ts.
  const tryPostPrComment = vi.fn(async ({ config, releaseContext, prNumber, dryRun }: any) => {
    if (!config.release.prComment) {
      return { posted: false }
    }
    try {
      const result = await prComment({
        prNumber,
        dryRun,
        config,
        releaseContext,
      })
      return typeof result === 'object'
        ? result
        : {
            posted: Boolean(result),
          }
    }
    catch {
      return { posted: false }
    }
  })
  const { describePrCommentOutcome, PR_COMMENT_STEP } = await importActual<typeof import('../pr-comment')>()
  return {
    prComment,
    tryPostPrComment,
    describePrCommentOutcome,
    PR_COMMENT_STEP,
  }
})

// The commands run as in a terminal, where the bump is confirmed (`confirmBump` is mocked)
let restoreTerminal: () => void

beforeEach(() => {
  restoreTerminal = setInteractiveTerminal(true)
})

afterEach(() => {
  restoreTerminal()
})

describe('Given release command', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const config = createMockConfig({
      bump: { type: 'patch' },
      release: {
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: true,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      },
      social: {
        twitter: {
          enabled: true,
        },
        slack: {
          enabled: true,
        },
      },
    })
    vi.mocked(loadRelizyConfig).mockResolvedValue(config)
    vi.mocked(executeHook).mockResolvedValue(undefined)
    vi.mocked(checkGitStatusIfDirty).mockReturnValue(undefined)
    vi.mocked(fetchGitTags).mockResolvedValue(undefined)
    vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [] } as any)
    vi.mocked(changelog).mockResolvedValue(undefined)
    vi.mocked(publish).mockResolvedValue(undefined)
    vi.mocked(providerRelease).mockResolvedValue({ detectedProvider: 'github', postedReleases: [] })
    vi.mocked(social).mockResolvedValue({
      results: [
        { platform: 'twitter', success: true },
        { platform: 'slack', success: true },
      ],
      hasErrors: false,
    })
    vi.mocked(prComment).mockResolvedValue(false)
    vi.mocked(createCommitAndTags).mockResolvedValue([])
  })

  describe('When running full release workflow', () => {
    it('Then loads config and executes hooks', async () => {
      await release({})

      expect(loadRelizyConfig).toHaveBeenCalled()
      expect(executeHook).toHaveBeenCalledWith('before:release', expect.any(Object), false)
    })

    it('Then runs all release steps in order', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })
      await release({})

      const callOrder = [
        bump,
        changelog,
        publish,
        providerRelease,
        social,
      ].map(step => vi.mocked(step).mock.invocationCallOrder[0])

      expect(callOrder.every(Boolean)).toBe(true)
      expect(callOrder).toEqual([...callOrder].sort((a, b) => a! - b!))
    })

    it('Then checks the social config when the release posts', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({})

      expect(socialSafetyCheck).toHaveBeenCalled()
    })

    it('Then does not check the social config with --no-social', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
        social: {
          twitter: { enabled: true },
        },
      })
      config.release.social = false
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({ social: false })

      expect(socialSafetyCheck).not.toHaveBeenCalled()
    })

    it('Then forwards the targeted version groups to every step', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({
        groups: ['header'],
      })

      for (const step of [
        bump,
        changelog,
        publish,
        providerRelease,
        social,
      ]) {
        expect(step).toHaveBeenCalledWith(expect.objectContaining({
          groups: ['header'],
        }))
      }
    })

    it('Then creates the tags of every version group that bumped', async () => {
      const nav = {
        name: '@scope/nav',
        version: '1.2.0',
        newVersion: '2.0.0',
        oldVersion: '1.2.0',
        path: '/nav',
        private: false,
        fromTag: '@scope/nav@1.2.0',
        commits: [],
        dependencies: [],
      }
      const groups = [
        {
          name: 'header',
          title: 'header',
          versionMode: 'independent' as const,
          bumped: true as const,
          bumpedPackages: [nav],
        },
      ]
      vi.mocked(bump).mockResolvedValue({
        bumpedPackages: [nav],
        bumped: true,
        groups,
      })

      await release({})

      expect(assertReleaseTagsAvailable).toHaveBeenCalledWith(expect.objectContaining({
        tags: ['@scope/nav@2.0.0'],
      }))
      expect(createCommitAndTags).toHaveBeenCalledWith(expect.objectContaining({ groups }))
    })

    it('Then executes success hook', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({})

      expect(executeHook).toHaveBeenNthCalledWith(
        4,
        'success:release',
        expect.any(Object),
        false,
        anyHookContext,
      )
    })

    it('Then gives the bump result and the overview of the release to the hooks after the bump', async () => {
      const bumpResult = {
        newVersion: '1.0.0',
        oldVersion: '0.9.0',
        bumpedPackages: [],
        bumped: true as const,
      }
      vi.mocked(bump).mockResolvedValue(bumpResult)

      await release({})

      expect(executeHook).toHaveBeenCalledWith('before:release', expect.any(Object), false)
      expect(executeHook).toHaveBeenCalledWith('success:release', expect.any(Object), false, {
        bumpResult,
        release: expect.objectContaining({
          groups: [
            expect.objectContaining({ version: '1.0.0', tag: 'v1.0.0' }),
          ],
        }),
      })
    })
  })

  describe('When skipping steps via config', () => {
    it('Then skips changelog when disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
      })
      config.release = {
        canary: false,
        commit: true,
        changelog: false,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: true,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      }
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(changelog).not.toHaveBeenCalled()
    })

    it('Then skips publish when disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
      })
      config.release = {
        canary: false,
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: false,
        push: true,
        providerRelease: true,
        social: true,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      }
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(publish).not.toHaveBeenCalled()
    })

    it('Then skips provider release when disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
      })
      config.release = {
        canary: false,
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: false,
        social: true,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      }
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(providerRelease).not.toHaveBeenCalled()
    })

    it('Then skips social when disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
      })
      config.release = {
        canary: false,
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: false,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      }
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(social).not.toHaveBeenCalled()
    })

    it('Then skips git status check when clean is disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
      })
      config.release = {
        canary: false,
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: true,
        prComment: true,
        sync: true,
        clean: false,
        noVerify: false,
        gitTag: true,
      }
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(checkGitStatusIfDirty).not.toHaveBeenCalled()
    })
  })

  describe('When the release does not publish', () => {
    it('Then it skips the safety check of the publication', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
        safetyCheck: true,
        release: {
          commit: false,
          changelog: false,
          releaseNotes: true,
          publish: false,
          push: false,
          providerRelease: false,
          social: false,
          prComment: false,
          sync: true,
          clean: true,
          noVerify: false,
          gitTag: false,
        },
      })
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      await release({})

      expect(publishSafetyCheck).not.toHaveBeenCalled()
    })
  })

  describe('When the provider is given', () => {
    it('Then the provider release uses it, over repo.provider', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({ provider: 'gitlab' })

      expect(providerRelease).toHaveBeenCalledWith(expect.objectContaining({ provider: 'gitlab' }))
    })
  })

  describe('When the options of the bump, changelog and publish sections are given', () => {
    it('Then forwards them to the config of the release', async () => {
      await release({
        capZeroMajor: false,
        outOfRangePeers: 'error',
        dependencyTypes: ['peerDependencies'],
        includeCommitBody: true,
        args: ['--provenance'],
        packageManager: 'pnpm',
        safetyCheckTimeout: 5000,
        checkWorkspaceDependencies: false,
      })

      expect(loadRelizyConfig).toHaveBeenCalledWith(expect.objectContaining({
        overrides: expect.objectContaining({
          bump: expect.objectContaining({
            capZeroMajor: false,
            outOfRangePeers: 'error',
            dependencyTypes: ['peerDependencies'],
          }),
          changelog: expect.objectContaining({ includeCommitBody: true }),
          publish: expect.objectContaining({
            args: ['--provenance'],
            packageManager: 'pnpm',
            safetyCheckTimeout: 5000,
            checkWorkspaceDependencies: false,
          }),
        }),
      }))
    })
  })

  describe('When a Slack changelog format is given', () => {
    it('Then forwards it to the social step', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })
      await release({ slackFormat: 'full' })

      expect(social).toHaveBeenCalledWith(expect.objectContaining({ slackFormat: 'full' }))
    })
  })

  describe('When in dry-run mode', () => {
    it('Then passes dryRun to all steps', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })
      await release({ dryRun: true })

      expect(bump).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
      expect(changelog).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
      expect(publish).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
      expect(providerRelease).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
      expect(social).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
    })

    it('Then passes dryRun to hooks', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })
      await release({ dryRun: true })

      expect(executeHook).toHaveBeenCalledWith('before:release', expect.any(Object), true)
      expect(executeHook).toHaveBeenCalledWith('success:release', expect.any(Object), true, anyHookContext)
    })
  })

  describe('When error occurs', () => {
    it('Then executes error hook', async () => {
      vi.mocked(bump).mockRejectedValue(new Error('Bump failed'))

      await expect(release({})).rejects.toThrow('Bump failed')

      expect(executeHook).toHaveBeenCalledWith('error:release', expect.any(Object), false, anyHookContext)
    })

    it('Then runs the error hook and posts the failed comment when a check fails, before the bump', async () => {
      vi.mocked(ensurePushAccess).mockRejectedValueOnce(new Error('relizy cannot push the release commit and tags to "origin"'))

      await expect(release({})).rejects.toThrow('cannot push')

      expect(bump).not.toHaveBeenCalled()
      expect(executeHook).not.toHaveBeenCalledWith('before:release', expect.any(Object), false)
      expect(executeHook).toHaveBeenCalledWith('error:release', expect.any(Object), false, undefined)
      expect(prComment).toHaveBeenCalledWith(expect.objectContaining({
        releaseContext: expect.objectContaining({
          status: 'failed',
          error: expect.stringContaining('cannot push'),
        }),
      }))
    })

    it('Then rethrows a cancelled prompt without the error hook nor the failed PR comment', async () => {
      vi.mocked(bump).mockRejectedValue(new RelizyCancelError('Bump refused'))

      await expect(release({})).rejects.toThrow(RelizyCancelError)

      expect(executeHook).not.toHaveBeenCalledWith('error:release', expect.any(Object), false, anyHookContext)
      expect(prComment).not.toHaveBeenCalled()
    })

    it('Then stops execution on error', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '2.0.0', bumpedPackages: [], bumped: true })
      vi.mocked(changelog).mockRejectedValue(new Error('Changelog failed'))

      await expect(release({})).rejects.toThrow('Changelog failed')

      expect(publish).not.toHaveBeenCalled()
      expect(providerRelease).not.toHaveBeenCalled()
      expect(social).not.toHaveBeenCalled()
    })
  })

  describe('When passing options to sub-commands', () => {
    it('Then passes options to bump', async () => {
      await release({ type: 'major' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          overrides: expect.objectContaining({
            bump: expect.objectContaining({ type: 'major' }),
          }),
        }),
      )
    })

    it('Then gives prCommentMode to the config as prComment.mode', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '2.0.0', bumpedPackages: [], bumped: true })

      await release({ prCommentMode: 'recreate' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          overrides: expect.objectContaining({
            prComment: { mode: 'recreate' },
          }),
        }),
      )
    })

    it('Then gives privatePackages to the config the sub-commands get', async () => {
      const bumpResult = { newVersion: '2.0.0', bumpedPackages: [], bumped: true }
      vi.mocked(bump).mockResolvedValue(bumpResult)

      await release({ privatePackages: 'release' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          overrides: expect.objectContaining({
            monorepo: expect.objectContaining({ privatePackages: 'release' }),
          }),
        }),
      )
      const config = await vi.mocked(loadRelizyConfig).mock.results[0]!.value
      expect(bump).toHaveBeenCalledWith(expect.objectContaining({ config }))
      expect(changelog).toHaveBeenCalledWith(expect.objectContaining({ config }))
    })

    it('Then passes bumpResult to subsequent steps', async () => {
      const bumpResult = { newVersion: '2.0.0', bumpedPackages: [], bumped: true }
      vi.mocked(bump).mockResolvedValue(bumpResult)

      await release({})

      expect(changelog).toHaveBeenCalledWith(
        expect.objectContaining({ bumpResult }),
      )
      expect(providerRelease).toHaveBeenCalledWith(
        expect.objectContaining({ bumpResult }),
      )
    })
  })

  describe('When posting PR comment', () => {
    it('Then posts success comment with release context', async () => {
      const bumpResult = { newVersion: '2.0.0', bumpedPackages: [], bumped: true }
      vi.mocked(bump).mockResolvedValue(bumpResult)

      await release({})

      expect(prComment).toHaveBeenCalledWith(
        expect.objectContaining({
          releaseContext: expect.objectContaining({
            status: 'success',
            bumpResult,
          }),
        }),
      )
    })

    it('Then gives the commit the release started from, to find the pull request after a merge', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '2.0.0', bumpedPackages: [], bumped: true })

      await release({})

      expect(prComment).toHaveBeenCalledWith(expect.objectContaining({
        releaseContext: expect.objectContaining({
          sha: expect.stringMatching(/^[0-9a-f]{40}$/),
        }),
      }))
    })

    it('Then posts no-release comment when no packages bumped', async () => {
      vi.mocked(bump).mockResolvedValue({ bumped: false })

      await release({})

      expect(prComment).toHaveBeenCalledWith(
        expect.objectContaining({
          releaseContext: expect.objectContaining({
            status: 'no-release',
          }),
        }),
      )
    })

    it('Then posts failed comment when error occurs', async () => {
      vi.mocked(bump).mockRejectedValue(new Error('Bump failed'))

      await expect(release({})).rejects.toThrow('Bump failed')

      expect(prComment).toHaveBeenCalledWith(
        expect.objectContaining({
          releaseContext: expect.objectContaining({
            status: 'failed',
            error: 'Bump failed',
          }),
        }),
      )
    })

    it('Then does not post when prComment is disabled', async () => {
      const config = createMockConfig({
        bump: { type: 'patch' },
        release: {
          commit: true,
          changelog: true,
          releaseNotes: true,
          publish: true,
          push: true,
          providerRelease: true,
          social: true,
          prComment: false,
          sync: true,
          clean: true,
          noVerify: false,
          gitTag: true,
        },
      })
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({})

      expect(prComment).not.toHaveBeenCalled()
    })

    it('Then passes prNumber to prComment', async () => {
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

      await release({ prNumber: 123 })

      expect(prComment).toHaveBeenCalledWith(
        expect.objectContaining({
          prNumber: 123,
        }),
      )
    })
  })

  describe('When guarding the release against a stale branch', () => {
    beforeEach(() => {
      vi.mocked(assertBranchUpToDateWithRemote).mockReset()
      vi.mocked(assertReleaseTagsAvailable).mockReset()
      vi.mocked(createCommitAndTags).mockReset().mockResolvedValue([])
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.1', bumpedPackages: [], bumped: true })
    })

    it('Then checks the remote branch during safety checks and right before publishing', async () => {
      await release({})

      expect(assertBranchUpToDateWithRemote).toHaveBeenCalledTimes(2)
      expect(vi.mocked(assertBranchUpToDateWithRemote).mock.invocationCallOrder[1]).toBeLessThan(vi.mocked(publish).mock.invocationCallOrder[0]!)
    })

    it('Then prepares the CI clone, and checks during the safety checks that the release can be pushed', async () => {
      await release({})

      expect(prepareCiRepository).toHaveBeenCalledWith(expect.any(String), {
        logger: expect.anything(),
      })
      expect(ensurePushAccess).toHaveBeenCalledWith({
        config: expect.objectContaining({
          release: expect.objectContaining({ push: true }),
        }),
      })
      expect(vi.mocked(ensurePushAccess).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(publish).mock.invocationCallOrder[0]!)
    })

    it('Then fails before publishing when the release cannot be pushed', async () => {
      vi.mocked(ensurePushAccess).mockRejectedValueOnce(new Error('relizy cannot push the release commit and tags to "origin" from GitLab CI: the job token cannot push.'))

      await expect(release({})).rejects.toThrow('cannot push')

      expect(bump).not.toHaveBeenCalled()
      expect(publish).not.toHaveBeenCalled()
    })

    it('Then fails in dry-run too when the release cannot be pushed', async () => {
      // Set when the tests run on a pull request
      vi.stubEnv('GITHUB_EVENT_NAME', undefined)
      vi.stubEnv('CI_PIPELINE_SOURCE', undefined)
      vi.mocked(ensurePushAccess).mockRejectedValueOnce(new Error('relizy cannot push the release commit and tags to "origin": git push --dry-run was refused.'))

      try {
        await expect(release({ dryRun: true })).rejects.toThrow('cannot push')
      }
      finally {
        vi.unstubAllEnvs()
      }

      expect(bump).not.toHaveBeenCalled()
    })

    it('Then only warns in the dry run of a pull request, whose token is read-only', async () => {
      const { logger } = await import('@maz-ui/node')
      vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')
      vi.mocked(ensurePushAccess).mockRejectedValueOnce(new Error('relizy cannot push the release commit and tags to "origin" from GitHub Actions.'))

      try {
        await release({ dryRun: true })
      }
      finally {
        vi.unstubAllEnvs()
      }

      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('The push is not checked on a pull request'))
      expect(bump).toHaveBeenCalled()
    })

    it('Then fails a release of a pull request that cannot be pushed', async () => {
      vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')
      vi.mocked(ensurePushAccess).mockRejectedValueOnce(new Error('relizy cannot push the release commit and tags to "origin" from GitHub Actions.'))

      try {
        await expect(release({})).rejects.toThrow('cannot push')
      }
      finally {
        vi.unstubAllEnvs()
      }
    })

    it('Then checks that the release tag is still available', async () => {
      await release({})

      expect(assertReleaseTagsAvailable).toHaveBeenCalledWith(expect.objectContaining({
        tags: ['v1.0.1'],
      }))
    })

    it('Then passes the created tags to the push', async () => {
      vi.mocked(createCommitAndTags).mockResolvedValue(['v1.0.1'])

      await release({})

      expect(pushCommitAndTags).toHaveBeenCalledWith(expect.objectContaining({
        tags: ['v1.0.1'],
      }))
    })

    it('Then runs the error:push hook when the before:push hook fails', async () => {
      vi.mocked(executeHook).mockImplementation(hook => hook === 'before:push'
        ? Promise.reject(new Error('hook failed'))
        : Promise.resolve(undefined))

      await expect(release({})).rejects.toThrow('hook failed')

      expect(pushCommitAndTags).not.toHaveBeenCalled()
      expect(executeHook).toHaveBeenCalledWith('error:push', expect.any(Object), false, anyHookContext)
    })

    describe('When the branch is behind its remote right before publishing', () => {
      beforeEach(() => {
        vi.mocked(assertBranchUpToDateWithRemote)
          .mockResolvedValueOnce(undefined)
          .mockRejectedValueOnce(new Error('The current branch is behind "origin/main"'))
      })

      it('Then aborts before publishing and rolls back the release files', async () => {
        await expect(release({})).rejects.toThrow('The current branch is behind "origin/main"')

        expect(publish).not.toHaveBeenCalled()
        expect(pushCommitAndTags).not.toHaveBeenCalled()
        expect(rollbackModifiedFiles).toHaveBeenCalled()
      })
    })

    describe('When the branch of a pull request received new commits after its dry run started', () => {
      beforeEach(() => {
        vi.mocked(assertBranchUpToDateWithRemote).mockRejectedValue(new BranchBehindRemoteError('origin/feat', 2))
      })

      afterEach(() => {
        vi.unstubAllEnvs()
      })

      it('Then only warns once, as the run of the latest commit previews them', async () => {
        const { logger } = await import('@maz-ui/node')
        vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')

        await release({ dryRun: true })

        const warnings = vi.mocked(logger.warn).mock.calls.filter(([message]) => String(message).startsWith('This run is outdated'))
        expect(warnings).toHaveLength(1)
        expect(publish).toHaveBeenCalled()
      })

      it('Then fails the dry run outside a pull request', async () => {
        vi.stubEnv('GITHUB_EVENT_NAME', undefined)
        vi.stubEnv('CI_PIPELINE_SOURCE', undefined)

        await expect(release({ dryRun: true })).rejects.toThrow('The current branch is behind "origin/feat" by 2 commits')
      })

      it('Then fails a release of a pull request', async () => {
        vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')

        await expect(release({})).rejects.toThrow('The current branch is behind "origin/feat"')
        expect(publish).not.toHaveBeenCalled()
      })

      it('Then fails the dry run of a pull request on another error', async () => {
        vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request')
        vi.mocked(assertBranchUpToDateWithRemote).mockRejectedValue(new Error('git rev-list failed'))

        await expect(release({ dryRun: true })).rejects.toThrow('git rev-list failed')
      })
    })

    describe('When the release tag already exists', () => {
      beforeEach(() => {
        vi.mocked(assertReleaseTagsAvailable).mockRejectedValue(new Error('Tag "v1.0.1" already exists'))
      })

      it('Then aborts before the changelog and rolls back the release files', async () => {
        await expect(release({})).rejects.toThrow('Tag "v1.0.1" already exists')

        expect(changelog).not.toHaveBeenCalled()
        expect(publish).not.toHaveBeenCalled()
        expect(rollbackModifiedFiles).toHaveBeenCalled()
      })

      it('Then does not roll back files in dry-run mode', async () => {
        await expect(release({ dryRun: true })).rejects.toThrow('Tag "v1.0.1" already exists')

        expect(rollbackModifiedFiles).not.toHaveBeenCalled()
      })
    })

    describe('When the push is disabled', () => {
      it('Then skips the remote branch check', async () => {
        const config = createMockConfig({
          bump: { type: 'patch' },
          release: {
            commit: true,
            push: false,
            publish: true,
            changelog: true,
            gitTag: true,
          },
        })
        vi.mocked(loadRelizyConfig).mockResolvedValue(config)

        await release({})

        expect(assertBranchUpToDateWithRemote).not.toHaveBeenCalled()
      })
    })

    describe('When the publish is disabled and the push enabled', () => {
      it('Then still checks the remote branch right before the push', async () => {
        const config = createMockConfig({
          bump: { type: 'patch' },
          release: {
            commit: true,
            push: true,
            publish: false,
            changelog: true,
            gitTag: true,
          },
        })
        vi.mocked(loadRelizyConfig).mockResolvedValue(config)

        await release({})

        expect(publish).not.toHaveBeenCalled()
        expect(assertBranchUpToDateWithRemote).toHaveBeenCalledTimes(2)
        expect(vi.mocked(assertBranchUpToDateWithRemote).mock.invocationCallOrder[1]).toBeLessThan(vi.mocked(pushCommitAndTags).mock.invocationCallOrder[0]!)
      })
    })
  })

  describe('When the call gives a resolved config and overrides', () => {
    it('Then loads over the config, with the options of the call over the overrides', async () => {
      const baseConfig = createMockConfig({
        bump: { type: 'patch' },
      }) as any
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: false } as any)

      await release({
        config: baseConfig,
        overrides: {
          bump: { preid: 'overlay', yes: true },
          publish: { tag: 'overlay' },
        },
        tag: 'call',
        yes: false,
      })

      const loadOptions = vi.mocked(loadRelizyConfig).mock.calls[0]![0]!
      expect(loadOptions.baseConfig).toBe(baseConfig)
      expect(loadOptions.overrides).toMatchObject({
        bump: { preid: 'overlay', yes: false },
        publish: { tag: 'call' },
      })
    })
  })

  describe('When running in canary mode', () => {
    // The mocked loadRelizyConfig returns what the real one resolves from `release.canary` (the flag, or a profile)
    function setupCanaryConfig(overrides: Parameters<typeof createMockConfig>[0] = {}) {
      const config = createMockConfig({
        bump: { type: 'patch' },
        ...overrides,
        release: {
          canary: true,
          commit: false,
          changelog: false,
          releaseNotes: true,
          publish: true,
          push: false,
          providerRelease: false,
          social: false,
          prComment: true,
          sync: true,
          clean: true,
          noVerify: false,
          gitTag: false,
        },
      })
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)
      return config
    }

    it('Then disables changelog, commit, push, providerRelease, social, and gitTag', async () => {
      setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true })

      expect(bump).toHaveBeenCalledWith(
        expect.objectContaining({ canary: true }),
      )
      expect(changelog).not.toHaveBeenCalled()
      expect(providerRelease).not.toHaveBeenCalled()
      expect(social).not.toHaveBeenCalled()
    })

    it('Then does not check the social config, which canary releases do not post to', async () => {
      setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true })

      expect(socialSafetyCheck).not.toHaveBeenCalled()
    })

    it('Then still publishes to npm in canary mode', async () => {
      setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true })

      expect(publish).toHaveBeenCalled()
    })

    it('Then still posts PR comment in canary mode', async () => {
      setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true })

      expect(prComment).toHaveBeenCalledWith(
        expect.objectContaining({
          releaseContext: expect.objectContaining({
            status: 'success',
          }),
        }),
      )
    })

    it('Then forces the prerelease type and takes the preid and the tag of the run', async () => {
      const config = setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.snapshot-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true, preid: 'snapshot', tag: 'next' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          overrides: expect.objectContaining({
            release: expect.objectContaining({ canary: true }),
          }),
        }),
      )
      expect(config.bump).toMatchObject({ type: 'prerelease', preid: 'snapshot' })
      expect(config.publish.tag).toBe('next')
    })

    it('Then defaults the preid and the tag to canary', async () => {
      const config = setupCanaryConfig()
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ canary: true })

      expect(config.bump).toMatchObject({ type: 'prerelease', preid: 'canary' })
      expect(config.publish.tag).toBe('canary')
    })

    it('Then canary from a profile has the same effect, the tag and the preid of the profile first', async () => {
      const config = setupCanaryConfig({
        profiles: {
          snapshot: {
            release: { canary: true },
            bump: { preid: 'snap' },
            publish: { tag: 'snapshots' },
          },
        },
      })
      config.profile = 'snapshot'
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.snap-abc1234', bumpedPackages: [], bumped: true })

      await release({ profile: 'snapshot' })

      expect(loadRelizyConfig).toHaveBeenCalledWith(expect.objectContaining({ profile: 'snapshot' }))
      expect(bump).toHaveBeenCalledWith(expect.objectContaining({ canary: true }))
      expect(config.bump).toMatchObject({ type: 'prerelease', preid: 'snap' })
      expect(config.publish.tag).toBe('snapshots')
      expect(changelog).not.toHaveBeenCalled()
    })

    it('Then --canary with a profile that is not a canary one keeps the canary preid and tag, not the ones of the profile', async () => {
      const config = setupCanaryConfig({
        profiles: {
          beta: {
            bump: { type: 'prerelease', preid: 'beta' },
            publish: { tag: 'beta' },
          },
        },
      })
      config.profile = 'beta'
      config.bump.preid = 'beta'
      config.publish.tag = 'beta'
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.canary-abc1234', bumpedPackages: [], bumped: true })

      await release({ profile: 'beta', canary: true })

      expect(config.bump).toMatchObject({ type: 'prerelease', preid: 'canary' })
      expect(config.publish.tag).toBe('canary')
    })

    it('Then --canary with a profile still takes the preid and the tag of the run', async () => {
      const config = setupCanaryConfig({
        profiles: {
          beta: {
            publish: { tag: 'beta' },
          },
        },
      })
      config.profile = 'beta'
      vi.mocked(bump).mockResolvedValue({ newVersion: '1.1.0-0.pr-abc1234', bumpedPackages: [], bumped: true })

      await release({
        profile: 'beta',
        canary: true,
        preid: 'pr',
        tag: 'pr',
      })

      expect(config.bump.preid).toBe('pr')
      expect(config.publish.tag).toBe('pr')
    })
  })
})

describe('Given the report of release', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch' },
      release: {
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: true,
        prComment: false,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      },
      social: {
        twitter: { enabled: true },
        slack: { enabled: true },
      },
    }))
    vi.mocked(createCommitAndTags).mockResolvedValue(['v1.0.0'])
    vi.mocked(publish).mockResolvedValue({
      publishedPackages: [{} as any, {} as any],
    })
    vi.mocked(providerRelease).mockResolvedValue({
      detectedProvider: 'github',
      postedReleases: [
        {
          name: 'v1.0.0',
          tag: 'v1.0.0',
          prerelease: false,
          version: '1.0.0',
        },
      ],
    })
  })

  it('Then returns what each step did', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumpedPackages: [],
      bumped: true,
    })
    vi.mocked(social).mockResolvedValue({
      results: [
        { platform: 'twitter', success: true },
        { platform: 'slack', success: false, error: 'down' },
      ],
      hasErrors: true,
    })

    const report = await release({})

    expect(report).toEqual(expect.objectContaining({
      status: 'released',
      released: true,
      dryRun: false,
      version: '1.0.0',
      tags: ['v1.0.0'],
    }))
    expect(report.steps).toEqual([
      { name: 'changelog', status: 'done' },
      { name: 'publish', status: 'done', detail: '2 packages' },
      { name: 'commit', status: 'done', detail: 'v1.0.0' },
      { name: 'push', status: 'done' },
      { name: 'providerRelease', status: 'done', detail: '1 release on github' },
      { name: 'social', status: 'failed', detail: 'slack: down' },
      { name: 'prComment', status: 'skipped' },
    ])
  })

  describe('When the release stages its versions', () => {
    const pkg = {
      name: 'pkg',
      version: '0.9.0',
      newVersion: '1.0.0',
      path: '/p',
      private: false,
      dependencies: [],
      commits: [],
    } as any

    beforeEach(async () => {
      const config = await loadRelizyConfig()
      config.publish.staged = true
      config.publish.approve = 'prompt'
      config.publish.registry = 'https://registry.npmjs.org/'
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)
      vi.mocked(bump).mockResolvedValue({
        newVersion: '1.0.0',
        oldVersion: '0.9.0',
        bumpedPackages: [pkg],
        bumped: true,
      })
      vi.mocked(publish).mockImplementation(() => {
        recordStagedVersion({
          name: 'pkg',
          version: '1.0.0',
          tag: 'latest',
          registry: 'https://registry.npmjs.org/',
          stageId: 'a1',
        })
        return Promise.resolve({
          publishedPackages: [pkg],
        })
      })
      vi.mocked(approveStagedVersions).mockImplementation(({ versions }) => Promise.resolve(versions.map(version => ({ ...version, status: 'approved' as const }))))
      for (const key of [
        'CI',
        'GITHUB_ACTIONS',
        'GITHUB_WORKFLOW',
        'CONTINUOUS_INTEGRATION',
        'BUILD_ID',
        'GITLAB_CI',
        'NPM_ID_TOKEN',
        'ACTIONS_ID_TOKEN_REQUEST_URL',
      ]) {
        vi.stubEnv(key, '')
      }
    })

    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('Then approves them after the provider release, before the posts, with one 2FA, and the report tells it', async () => {
      const onPrompt = vi.fn().mockResolvedValue(true)

      const report = await release({
        onPrompt,
        onOtp: () => '123456',
        onConfirm: () => true,
      })

      expect(onPrompt).toHaveBeenCalledWith(expect.objectContaining({ kind: 'approve-staged' }))
      expect(report.steps.map(step => step.name)).toEqual([
        'changelog',
        'publish',
        'commit',
        'push',
        'providerRelease',
        'approve',
        'social',
        'prComment',
      ])
      expect(report.steps.find(step => step.name === 'approve')).toEqual({ name: 'approve', status: 'done', detail: 'Approved 1 staged version' })
      expect(report.publish).toMatchObject({
        staged: [
          { name: 'pkg', approved: true },
        ],
        install: expect.stringContaining('pkg@1.0.0'),
      })
      expect(social).toHaveBeenCalled()
    })

    it('Then approves a canary right after its publish, then rolls its files back', async () => {
      const config = await loadRelizyConfig()
      config.release.canary = true
      vi.mocked(loadRelizyConfig).mockResolvedValue(config)

      const report = await release({
        canary: true,
        onPrompt: () => true,
        onOtp: () => '1',
        onConfirm: () => true,
      })

      expect(report.steps.find(step => step.name === 'approve')).toMatchObject({ status: 'done' })
      expect(vi.mocked(approveStagedVersions).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(rollbackModifiedFiles).mock.invocationCallOrder.at(-1)!)
    })

    it('Then keeps the versions staged before a failed publish, and tells how to approve or reject them', async () => {
      vi.mocked(publish).mockImplementation(() => {
        recordStagedVersion({
          name: 'pkg',
          version: '1.0.0',
          tag: 'latest',
          registry: 'https://registry.npmjs.org/',
          stageId: 'a1',
        })
        return Promise.reject(new Error('E403'))
      })

      await expect(release({
        onConfirm: () => true,
      })).rejects.toThrow('E403')
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Staged before the failure, still awaiting approval: pkg@1.0.0. Approve them with "relizy stage approve", or reject them with "relizy stage reject pkg"'))
    })

    it('Then never fails the release when nothing is approved: the posts wait, the report lists what awaits', async () => {
      const report = await release({
        onPrompt: () => false,
        onConfirm: () => true,
      })

      expect(report.status).toBe('released')
      expect(report.steps.find(step => step.name === 'approve')).toMatchObject({ status: 'skipped' })
      expect(report.publish).not.toHaveProperty('install')
      expect(report.publish!.staged).toEqual([
        {
          name: 'pkg',
          version: '1.0.0',
          tag: 'latest',
          registry: 'https://registry.npmjs.org/',
          stageId: 'a1',
        },
      ])
      expect(social).not.toHaveBeenCalled()
      expect(approveStagedVersions).not.toHaveBeenCalled()
    })
  })

  it('Then is not released in dry-run', async () => {
    vi.mocked(bump).mockResolvedValue({ newVersion: '1.0.0', bumpedPackages: [], bumped: true })

    const report = await release({ dryRun: true })

    expect(report).toEqual(expect.objectContaining({ status: 'released', released: false, dryRun: true }))
  })

  it('Then reports when there is nothing to release', async () => {
    vi.mocked(bump).mockResolvedValue({ bumped: false })

    const report = await release({})

    expect(report).toEqual(expect.objectContaining({ status: 'nothing', released: false, steps: [] }))
    expect(changelog).not.toHaveBeenCalled()
  })

  it('Then a push failing after the publish tells how to resume, from the same commit only', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumpedPackages: [],
      bumped: true,
    })
    vi.mocked(pushCommitAndTags).mockRejectedValueOnce(new Error('push refused'))
    const warn = vi.spyOn(logger, 'warn')

    await expect(release({})).rejects.toThrow('push refused')

    // In CI the same commit is re-run, on a laptop the local commit is pushed: describeResumeHint tells both
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^2 versions are already published.* See https:\/\/relizy\.dev\/guide\/resume-a-release$/))
    warn.mockRestore()
  })

  it('Then a branch that could not be merged into the release commit gives neither a push nor a re-run', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumpedPackages: [],
      bumped: true,
    })
    vi.mocked(pushCommitAndTags).mockRejectedValueOnce(new RejectedPushMergeError('origin/main', ['v1.0.0']))
    const warn = vi.spyOn(logger, 'warn')

    await expect(release({})).rejects.toThrow('git fetch --tags && git merge v1.0.0 && git push')

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Merge the release commit as the error tells'))
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('--skip-existing-versions'))
    warn.mockRestore()
  })

  it('Then a failure before any publish gives no hint to resume', async () => {
    vi.mocked(bump).mockRejectedValueOnce(new Error('Bump failed'))
    const warn = vi.spyOn(logger, 'warn')

    await expect(release({})).rejects.toThrow('Bump failed')

    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('--skip-existing-versions'))
    warn.mockRestore()
  })
})

describe('Given the output of release in CI', () => {
  const env = { ...process.env }
  let output: string[]

  beforeEach(async () => {
    vi.clearAllMocks()
    Object.assign(process.env, { RELIZY_REPORTER: 'ci', NO_COLOR: '1' })
    delete process.env.GITHUB_ACTIONS
    delete process.env.GITLAB_CI
    const { logger } = await import('@maz-ui/node')
    vi.mocked(logger.removeReporter).mockReturnValue({
      options: { reporters: [] },
    } as never)
    output = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      output.push(String(chunk))
      return true
    })
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch' },
      release: {
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: true,
        push: true,
        providerRelease: true,
        social: true,
        prComment: false,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      },
      social: {
        twitter: { enabled: true },
        slack: { enabled: true },
      },
    }))
    vi.mocked(createCommitAndTags).mockResolvedValue(['v1.0.0'])
    vi.mocked(publish).mockResolvedValue({
      publishedPackages: [
        { name: 'pkg-a', version: '0.9.0', newVersion: '1.0.0' } as any,
      ],
    })
    vi.mocked(providerRelease).mockResolvedValue({
      detectedProvider: 'github',
      postedReleases: [
        {
          name: 'v1.0.0',
          tag: 'v1.0.0',
          prerelease: false,
          version: '1.0.0',
        },
      ],
    })
    vi.mocked(social).mockResolvedValue({
      results: [
        { platform: 'twitter', success: true },
      ],
      hasErrors: false,
    })
  })

  afterEach(() => {
    process.env = { ...env }
    vi.restoreAllMocks()
  })

  it('Then fails right away without --yes in CI, with the fix, before any step', async () => {
    setInteractiveTerminal(false)
    process.env.GITHUB_ACTIONS = 'true'
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch', yes: false },
    }))
    const message = 'relizy release asks to confirm the new versions, but the terminal is not interactive (GitHub Actions): run "relizy release --yes" to confirm them in advance'

    await expect(release({})).rejects.toThrow(message)

    expect(bump).not.toHaveBeenCalled()
    // An annotation of the run, with the fix
    expect(output.join('').split('\n')).toContain(`::error title=relizy: Checks failed::${message}%0AFull log: node_modules/.cache/relizy/release.log`)
  })

  it('Then shows what each step did, then the summary', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [
        {
          name: 'pkg-a',
          path: '/pkg-a',
          version: '0.9.0',
          oldVersion: '0.9.0',
          newVersion: '1.0.0',
          commits: [],
          reason: 'commits',
        } as any,
      ],
    })

    await release({ safetyCheck: false })

    const lines = output.join('').split('\n')
    expect(lines).toEqual(expect.arrayContaining([
      'relizy release · ci',
      '▸ Checking the release',
      expect.stringMatching(/^✔ Ready to release \(tokens, registry, branch\) {2}\d+ms$/),
      expect.stringMatching(/^✔ pkg-a {2}0\.9\.0 {2}→ {2}1\.0\.0 {2}forced {2}\d+ms$/),
      // The package and the root changelog
      expect.stringMatching(/^✔ 2 changelogs written {2}\d+ms$/),
      expect.stringMatching(/^✔ Published pkg-a@1\.0\.0 {2}\d+ms$/),
      expect.stringMatching(/^✔ Committed and tagged v1\.0\.0 {2}\d+ms$/),
      expect.stringMatching(/^✔ Pushed the commit and the tags {2}\d+ms$/),
      expect.stringMatching(/^✔ 1 GitHub release created {2}\d+ms$/),
      expect.stringMatching(/^✔ Posted on twitter {2}\d+ms$/),
      '○ PR comment skipped (release.prComment: false)',
      expect.stringMatching(/^ {2}✔ Publish +pkg-a@1\.0\.0 · latest · registry\.npmjs\.org$/),
      expect.stringMatching(/^ {2}✔ Commit and tags +a1b2c3d · v1\.0\.0$/),
      expect.stringMatching(/^ {2}✔ Push +main → origin\/main$/),
      expect.stringMatching(/^ {4}Install +pnpm add pkg-a@1\.0\.0$/),
      expect.stringMatching(new RegExp(`^✔ Released ${ROOT_PACKAGE_NAME} 1\\.0\\.0 {2}\\d+ms$`)),
    ]))
  })

  it('Then checks the versions on the registries before writing the changelogs', async () => {
    const bumpedPackages = [
      {
        name: 'pkg-a',
        path: '/pkg-a',
        version: '0.9.0',
        oldVersion: '0.9.0',
        newVersion: '1.0.0',
        commits: [],
        reason: 'commits',
      },
    ] as any
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages,
    })
    vi.mocked(assertVersionsAvailable).mockRejectedValueOnce(new Error('These versions are already published'))

    await expect(release({})).rejects.toThrow('These versions are already published')

    expect(assertVersionsAvailable).toHaveBeenCalledWith(expect.objectContaining({ packages: bumpedPackages }))
    expect(changelog).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('Then marks the social posts skipped when no platform posted, with why', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0-beta.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })
    vi.mocked(social).mockResolvedValue({
      results: [
        { platform: 'twitter', success: true, skipped: 'prerelease' },
      ],
      hasErrors: false,
    })

    await release({ safetyCheck: false })

    const lines = output.join('').split('\n')
    expect(lines).toEqual(expect.arrayContaining([
      expect.stringMatching(/^✔ twitter skipped \(prerelease\) {2}\d+ms$/),
      expect.stringMatching(/^ {2}○ Social media +skipped \(twitter: prerelease\)$/),
    ]))
  })

  it('Then skips the social posts without platform enabled, with why', async () => {
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      release: { social: true, prComment: false },
      social: {
        twitter: { enabled: false },
        slack: { enabled: false },
      },
    }))
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })

    await release({ safetyCheck: false })

    expect(social).not.toHaveBeenCalled()
    expect(output.join('').split('\n')).toContain('○ Social posts skipped (no platform enabled)')
  })

  it('Then marks the steps that failed without stopping the release', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })
    vi.mocked(providerRelease).mockResolvedValue({ detectedProvider: 'github', postedReleases: [], error: 'Bad credentials' })
    vi.mocked(social).mockResolvedValue({
      results: [
        { platform: 'twitter', success: true },
        { platform: 'slack', success: false, error: 'down' },
      ],
      hasErrors: true,
    })

    await release({})

    const lines = output.join('').split('\n')
    expect(lines).toEqual(expect.arrayContaining([
      expect.stringMatching(/^▲ GitHub release failed: Bad credentials {2}\d+ms$/),
      expect.stringMatching(/^▲ Posted on twitter, slack failed {2}\d+ms$/),
      expect.stringMatching(/^ {2}▲ Provider release +Bad credentials$/),
      expect.stringMatching(new RegExp(`^✔ Released ${ROOT_PACKAGE_NAME} 1\\.0\\.0 {2}\\d+ms$`)),
    ]))
  })

  it('Then comments the pull request with the summary of the steps done before', async () => {
    const config = createMockConfig({
      bump: { type: 'patch' },
      release: {
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: false,
        push: false,
        providerRelease: false,
        social: false,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      },
    })
    vi.mocked(loadRelizyConfig).mockResolvedValue(config)
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })
    vi.mocked(prComment).mockResolvedValue(true)

    await release({})

    const { releaseContext } = vi.mocked(prComment).mock.calls[0]![0]!
    expect(releaseContext?.report?.steps.map(step => step.name)).toEqual([
      'changelog',
      'publish',
      'commit',
      'push',
      'providerRelease',
      'social',
    ])
    expect(output.join('')).toMatch(/✔ Pull request commented {2}\d+ms\n/)
  })

  it('Then gives the AI rewrites, their tokens and their cost to the comment and to the summary of the release', async () => {
    const config = createMockConfig({
      bump: { type: 'patch' },
      release: {
        commit: true,
        changelog: true,
        releaseNotes: true,
        publish: false,
        push: false,
        providerRelease: true,
        social: true,
        prComment: true,
        sync: true,
        clean: true,
        noVerify: false,
        gitTag: true,
      },
      social: {
        twitter: { enabled: true },
      },
    })
    vi.mocked(loadRelizyConfig).mockResolvedValue(config)
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })
    // The steps record their AI rewrites, as the real ones do
    vi.mocked(providerRelease).mockImplementation(() => {
      recordAIRewrite({
        subject: 'the notes of v1.0.0',
        provider: 'claude-code',
        simulated: false,
        durationMs: 4000,
        inputTokens: 3000,
        outputTokens: 600,
        costUsd: 0.01,
      })
      return Promise.resolve({ detectedProvider: 'github', postedReleases: [] })
    })
    vi.mocked(social).mockImplementation(() => {
      recordAIRewrite({
        subject: 'the Twitter post',
        provider: 'claude-code',
        simulated: false,
        durationMs: 2000,
        inputTokens: 1200,
        outputTokens: 200,
        costUsd: 0.02,
      })
      return Promise.resolve({
        results: [
          { platform: 'twitter', success: true },
        ],
        hasErrors: false,
      })
    })
    vi.mocked(prComment).mockResolvedValue(true)

    const report = await release({})

    const ai = {
      provider: 'claude-code',
      rewrites: 2,
      simulated: false,
      durationMs: 6000,
      inputTokens: 4200,
      outputTokens: 800,
      costUsd: 0.03,
    }
    expect(vi.mocked(prComment).mock.calls[0]![0]!.releaseContext?.report?.ai).toEqual(ai)
    expect(report.ai).toEqual(ai)
    expect(output.join('')).toContain('2 rewrites by claude-code in 6.0s · 5k tokens · $0.030')
  })

  it('Then comments the pull request when there is nothing to release', async () => {
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch' },
      release: { prComment: true },
    }))
    vi.mocked(bump).mockResolvedValue({ bumped: false })
    vi.mocked(prComment).mockResolvedValue(false)

    await release({})

    expect(vi.mocked(prComment).mock.calls[0]![0]!.releaseContext).toEqual(expect.objectContaining({
      status: 'no-release',
      report: expect.objectContaining({ status: 'nothing' }),
    }))
    expect(output.join('')).toMatch(/✔ No pull request to comment {2}\d+ms\n/)
  })

  it('Then tells why the pull request of a failed release is not commented', async () => {
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch' },
      release: { prComment: true },
    }))
    vi.mocked(bump).mockRejectedValue(new Error('bump failed'))
    vi.mocked(prComment).mockResolvedValue({ posted: false, reason: 'no GitLab token' } as any)
    const warn = vi.spyOn(logger, 'warn')

    await expect(release({ safetyCheck: false })).rejects.toThrow('bump failed')

    expect(warn).toHaveBeenCalledWith('Pull request not commented: no GitLab token')
  })

  it('Then tells why the pull request is not commented', async () => {
    vi.mocked(loadRelizyConfig).mockResolvedValue(createMockConfig({
      bump: { type: 'patch' },
      release: { prComment: true },
    }))
    vi.mocked(bump).mockResolvedValue({
      bumped: true,
      oldVersion: '0.9.0',
      newVersion: '1.0.0',
      bumpedPackages: [],
    })
    vi.mocked(prComment).mockResolvedValue({ posted: false, reason: 'no GitLab token' } as any)

    const report = await release({ safetyCheck: false })

    expect(output.join('')).toMatch(/▲ Pull request not commented: no GitLab token {2}\d+ms\n/)
    expect(report.steps).toContainEqual({ name: 'prComment', status: 'failed', detail: 'no GitLab token' })
  })

  it('Then tells when there is nothing to release', async () => {
    vi.mocked(bump).mockResolvedValue({ bumped: false })

    await release({ safetyCheck: false })

    expect(output.join('')).toMatch(/✔ No commit to release {2}\d+ms\n/)
    expect(output.join('')).toMatch(/○ Nothing to release {2}\d+ms\n/)
  })

  it('Then shows the error once, with the step that failed and the summary of the steps done', async () => {
    vi.mocked(bump).mockResolvedValue({
      newVersion: '1.0.0',
      oldVersion: '0.9.0',
      bumped: true,
      bumpedPackages: [],
    })
    vi.mocked(publish).mockRejectedValue(new Error('E403 Forbidden'))

    await expect(release({ safetyCheck: false })).rejects.toThrow('E403 Forbidden')

    const text = output.join('')
    expect(text).toMatch(/✖ Publishing the packages failed {2}\d+ms\n/)
    expect(text).toMatch(/ {2}✔ Changelog +done\n/)
    // The failed step is told by the error, not by the summary
    expect(text).not.toMatch(/ {2}✔ Publish/)
    expect(text).toContain('✖ Publish failed\n  E403 Forbidden\n')
  })
})
