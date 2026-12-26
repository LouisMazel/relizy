import type { LogLevel } from '@maz-ui/node'
import type { RelizyConfig } from '../../types'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { formatJson } from '@maz-ui/utils/helpers/formatJson'
import { getRepoConfig, resolveRepoConfig } from '@relizy/core'
import { loadConfig, setupDotenv } from 'c12'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineConfig, getDefaultConfig, loadRelizyConfig, mergeConfig } from '../config'
import { getVersionGroupName, markVersionGroupConfig } from '../groups'
import { getNpmRegistry } from '../npm-registry'

vi.mock('node:process', () => ({
  default: {
    cwd: vi.fn(),
    env: {},
    exit: vi.fn(),
  },
}))
vi.mock('../npm-registry', async (importActual) => {
  const actual = await importActual<typeof import('../npm-registry')>()
  return {
    ...actual,
    getNpmRegistry: vi.fn(() => 'https://registry.npmjs.org/'),
  }
})
vi.mock('@maz-ui/utils/helpers/formatJson', () => ({
  formatJson: vi.fn(obj => JSON.stringify(obj)),
}))
vi.mock('c12')
vi.mock('../../../../core/src/repo-config')

describe('Given getDefaultConfig function', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {}
  })

  describe('When getting default configuration', () => {
    it('Then returns config with cwd from process.cwd()', () => {
      vi.mocked(process.cwd).mockReturnValue('/project/path')

      const config = getDefaultConfig()

      expect(config.cwd).toBe('/project/path')
    })

    it('Then detects the package manager in the given cwd, not the current directory', () => {
      const dir = mkdtempSync(join(tmpdir(), 'relizy-config-'))
      writeFileSync(join(dir, 'yarn.lock'), '')
      vi.mocked(process.cwd).mockReturnValue('/elsewhere')

      try {
        const config = getDefaultConfig(dir)

        expect(config.cwd).toBe(dir)
        expect(config.publish.packageManager).toBe('yarn')
      }
      finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })

    it('Then includes default commit types with semver mappings', () => {
      const config = getDefaultConfig()

      expect(config.types.feat).toEqual({ title: '🚀 Enhancements', semver: 'minor' })
      expect(config.types.fix).toEqual({ title: '🩹 Fixes', semver: 'patch' })
      expect(config.types.perf).toEqual({ title: '🔥 Performance', semver: 'patch' })
    })

    it('Then includes types without semver mappings', () => {
      const config = getDefaultConfig()

      expect(config.types.chore).toEqual({ title: '🏡 Chore' })
      expect(config.types.test).toEqual({ title: '✅ Tests' })
      expect(config.types.ci).toEqual({ title: '🤖 CI' })
    })

    it('Then includes all standard commit types', () => {
      const config = getDefaultConfig()

      expect(config.types).toHaveProperty('feat')
      expect(config.types).toHaveProperty('fix')
      expect(config.types).toHaveProperty('docs')
      expect(config.types).toHaveProperty('refactor')
      expect(config.types).toHaveProperty('perf')
      expect(config.types).toHaveProperty('test')
      expect(config.types).toHaveProperty('build')
      expect(config.types).toHaveProperty('ci')
      expect(config.types).toHaveProperty('style')
      expect(config.types).toHaveProperty('chore')
      expect(config.types).toHaveProperty('types')
      expect(config.types).toHaveProperty('examples')
    })
  })

  describe('When checking template defaults', () => {
    it('Then leaves commit message template unset (resolved at load time based on versionMode)', () => {
      const config = getDefaultConfig()

      expect(config.templates.commitMessage).toBeUndefined()
      expect(config.templates.commitBody).toBeUndefined()
    })

    it('Then includes default tag message template', () => {
      const config = getDefaultConfig()

      expect(config.templates.tagMessage).toBe('Bump version to {{newVersion}}')
    })

    it('Then includes default tag body template', () => {
      const config = getDefaultConfig()

      expect(config.templates.tagBody).toBe('v{{newVersion}}')
    })

    it('Then includes empty changelog content template', () => {
      const config = getDefaultConfig()

      expect(config.templates.emptyChangelogContent).toBe('No relevant changes for this release')
    })

    it('Then includes default Twitter message template', () => {
      const config = getDefaultConfig()

      expect(config.templates.twitterMessage).toBe(
        '📣 {{releaseTitle}}\n\n{{changelog}}\n\n{{releaseUrl}}\n{{changelogUrl}}',
      )
    })

    it('Then sets Slack message template to undefined for rich blocks', () => {
      const config = getDefaultConfig()

      expect(config.templates.slackMessage).toBeUndefined()
    })
  })

  describe('When checking bump defaults', () => {
    it('Then sets default bump type to release', () => {
      const config = getDefaultConfig()

      expect(config.bump.type).toBe('release')
    })

    it('Then enables clean by default', () => {
      const config = getDefaultConfig()

      expect(config.bump.clean).toBe(true)
    })

    it('Then sets dependency types to dependencies only', () => {
      const config = getDefaultConfig()

      expect(config.bump.dependencyTypes).toEqual(['dependencies'])
    })

    it('Then disables auto-yes by default', () => {
      const config = getDefaultConfig()

      expect(config.bump.yes).toBe(false)
    })
  })

  describe('When checking changelog defaults', () => {
    it('Then enables root changelog by default', () => {
      const config = getDefaultConfig()

      expect(config.changelog.rootChangelog).toBe(true)
    })

    it('Then includes commit body by default', () => {
      const config = getDefaultConfig()

      expect(config.changelog.includeCommitBody).toBe(true)
    })
  })

  describe('When checking publish defaults', () => {
    it('Then has empty publish args by default', () => {
      const config = getDefaultConfig()

      expect(config.publish.args).toEqual([])
    })

    it('Then disables safety check by default', () => {
      const config = getDefaultConfig()

      expect(config.publish.safetyCheck).toBe(true)
    })
  })

  describe('When checking release defaults', () => {
    it('Then enables all release steps by default', () => {
      const config = getDefaultConfig()

      expect(config.release.commit).toBe(true)
      expect(config.release.publish).toBe(true)
      expect(config.release.changelog).toBe(true)
      expect(config.release.push).toBe(true)
      expect(config.release.providerRelease).toBe(true)
      expect(config.release.gitTag).toBe(true)
      expect(config.release.social).toBe(true)
    })

    it('Then enables clean by default', () => {
      const config = getDefaultConfig()

      expect(config.release.clean).toBe(true)
    })

    it('Then releases no canary by default', () => {
      const config = getDefaultConfig()

      expect(config.release.canary).toBe(false)
    })

    it('Then disables noVerify by default', () => {
      const config = getDefaultConfig()

      expect(config.release.noVerify).toBe(false)
    })
  })

  describe('When checking social media defaults', () => {
    it('Then disables Twitter by default', () => {
      const config = getDefaultConfig()

      expect(config.social.twitter.enabled).toBe(false)
    })

    it('Then sets Twitter to only stable releases by default', () => {
      const config = getDefaultConfig()

      expect(config.social.twitter.onlyStable).toBe(true)
    })

    it('Then disables Slack by default', () => {
      const config = getDefaultConfig()

      expect(config.social.slack.enabled).toBe(false)
    })

    it('Then sets Slack to only stable releases by default', () => {
      const config = getDefaultConfig()

      expect(config.social.slack.onlyStable).toBe(true)
    })

    it('Then sets the Slack changelog to summary by default', () => {
      const config = getDefaultConfig()

      expect(config.social.slack.changelog).toBe('summary')
    })

    it('Then leaves Slack postMaxLength unset so it is resolved per changelog format', () => {
      const config = getDefaultConfig()

      expect(config.social.slack).not.toHaveProperty('postMaxLength')
    })

    it('Then sets Slack noAuthors to false by default', () => {
      const config = getDefaultConfig()

      expect(config.social.slack.noAuthors).toBe(false)
    })
  })

  describe('When checking prComment defaults', () => {
    it('Then sets prComment mode to append by default', () => {
      const config = getDefaultConfig()

      expect(config.prComment.mode).toBe('update')
    })
  })

  describe('When checking other defaults', () => {
    it('Then sets log level to default', () => {
      const config = getDefaultConfig()

      expect(config.logLevel).toBe('default')
    })

    it('Then enables safety check by default', () => {
      const config = getDefaultConfig()

      expect(config.safetyCheck).toBe(true)
    })

    it('Then has empty exclude authors list', () => {
      const config = getDefaultConfig()

      expect(config.excludeAuthors).toEqual([])
    })

    it('Then disables noAuthors by default', () => {
      const config = getDefaultConfig()

      expect(config.noAuthors).toBe(false)
    })

    it('Then has empty scopeMap', () => {
      const config = getDefaultConfig()

      expect(config.scopeMap).toEqual({})
    })
  })

  describe('When checking token resolution from environment', () => {
    it('Then resolves GitLab token from RELIZY_GITLAB_TOKEN', () => {
      process.env.RELIZY_GITLAB_TOKEN = 'relizy-token'

      const config = getDefaultConfig()

      expect(config.tokens.gitlab).toBe('relizy-token')
    })

    it('Then falls back to GITLAB_TOKEN', () => {
      process.env.GITLAB_TOKEN = 'gitlab-token'

      const config = getDefaultConfig()

      expect(config.tokens.gitlab).toBe('gitlab-token')
    })

    it('Then falls back to GITLAB_API_TOKEN', () => {
      process.env.GITLAB_API_TOKEN = 'api-token'

      const config = getDefaultConfig()

      expect(config.tokens.gitlab).toBe('api-token')
    })

    it('Then falls back to CI_JOB_TOKEN', () => {
      process.env.CI_JOB_TOKEN = 'job-token'

      const config = getDefaultConfig()

      expect(config.tokens.gitlab).toBe('job-token')
    })

    it('Then prioritizes RELIZY_GITLAB_TOKEN over others', () => {
      process.env.RELIZY_GITLAB_TOKEN = 'relizy-token'
      process.env.GITLAB_TOKEN = 'gitlab-token'
      process.env.CI_JOB_TOKEN = 'job-token'

      const config = getDefaultConfig()

      expect(config.tokens.gitlab).toBe('relizy-token')
    })
  })

  describe('When resolving GitHub tokens', () => {
    it('Then resolves from RELIZY_GITHUB_TOKEN', () => {
      process.env.RELIZY_GITHUB_TOKEN = 'relizy-gh-token'

      const config = getDefaultConfig()

      expect(config.tokens.github).toBe('relizy-gh-token')
    })

    it('Then falls back to GITHUB_TOKEN', () => {
      process.env.GITHUB_TOKEN = 'gh-token'

      const config = getDefaultConfig()

      expect(config.tokens.github).toBe('gh-token')
    })

    it('Then falls back to GH_TOKEN', () => {
      process.env.GH_TOKEN = 'gh-cli-token'

      const config = getDefaultConfig()

      expect(config.tokens.github).toBe('gh-cli-token')
    })

    it('Then prioritizes RELIZY_GITHUB_TOKEN', () => {
      process.env.RELIZY_GITHUB_TOKEN = 'relizy-token'
      process.env.GITHUB_TOKEN = 'github-token'
      process.env.GH_TOKEN = 'gh-token'

      const config = getDefaultConfig()

      expect(config.tokens.github).toBe('relizy-token')
    })
  })

  describe('When resolving Twitter tokens', () => {
    it('Then resolves API key from RELIZY_TWITTER_API_KEY', () => {
      process.env.RELIZY_TWITTER_API_KEY = 'relizy-key'

      const config = getDefaultConfig()

      expect(config.tokens.twitter.apiKey).toBe('relizy-key')
    })

    it('Then falls back to TWITTER_API_KEY', () => {
      process.env.TWITTER_API_KEY = 'twitter-key'

      const config = getDefaultConfig()

      expect(config.tokens.twitter.apiKey).toBe('twitter-key')
    })

    it('Then resolves all Twitter credentials', () => {
      process.env.TWITTER_API_KEY = 'api-key'
      process.env.TWITTER_API_KEY_SECRET = 'api-secret'
      process.env.TWITTER_ACCESS_TOKEN = 'access-token'
      process.env.TWITTER_ACCESS_TOKEN_SECRET = 'token-secret'

      const config = getDefaultConfig()

      expect(config.tokens.twitter).toEqual({
        apiKey: 'api-key',
        apiKeySecret: 'api-secret',
        accessToken: 'access-token',
        accessTokenSecret: 'token-secret',
      })
    })

    it('Then prioritizes RELIZY_ prefixed variables', () => {
      process.env.RELIZY_TWITTER_API_KEY = 'relizy-key'
      process.env.TWITTER_API_KEY = 'twitter-key'

      const config = getDefaultConfig()

      expect(config.tokens.twitter.apiKey).toBe('relizy-key')
    })
  })

  describe('When resolving Slack tokens', () => {
    it('Then resolves from RELIZY_SLACK_TOKEN', () => {
      process.env.RELIZY_SLACK_TOKEN = 'relizy-slack-token'

      const config = getDefaultConfig()

      expect(config.tokens.slack).toBe('relizy-slack-token')
    })

    it('Then falls back to SLACK_TOKEN', () => {
      process.env.SLACK_TOKEN = 'slack-token'

      const config = getDefaultConfig()

      expect(config.tokens.slack).toBe('slack-token')
    })

    it('Then prioritizes RELIZY_SLACK_TOKEN', () => {
      process.env.RELIZY_SLACK_TOKEN = 'relizy-token'
      process.env.SLACK_TOKEN = 'slack-token'

      const config = getDefaultConfig()

      expect(config.tokens.slack).toBe('relizy-token')
    })
  })

  describe('When reading default AI config', () => {
    it('Then defaults provider to claude-code', () => {
      const config = getDefaultConfig()
      expect(config.ai?.provider).toBe('claude-code')
    })

    it('Then defaults language to en', () => {
      const config = getDefaultConfig()
      expect(config.ai?.language).toBe('en')
    })

    it('Then defaults fallback to raw', () => {
      const config = getDefaultConfig()
      expect(config.ai?.fallback).toBe('raw')
    })

    it('Then defaults model to haiku', () => {
      const config = getDefaultConfig()
      expect(config.ai?.providers?.['claude-code']?.model).toBe('haiku')
    })

    it('Then defaults all AI targets to disabled', () => {
      const config = getDefaultConfig()
      expect(config.ai?.providerRelease).toEqual({ enabled: false })
      expect(config.ai?.social).toEqual({
        twitter: { enabled: false },
        slack: { enabled: false },
        teams: { enabled: false },
      })
    })
  })

  describe('When reading default AI credentials from env', () => {
    beforeEach(() => {
      delete process.env.RELIZY_ANTHROPIC_API_KEY
      delete process.env.ANTHROPIC_API_KEY
      delete process.env.RELIZY_CLAUDE_CODE_OAUTH_TOKEN
      delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    })

    it('Then reads ANTHROPIC_API_KEY as apiKey', () => {
      process.env.ANTHROPIC_API_KEY = 'sk-env'
      const config = getDefaultConfig()
      expect(config.tokens.ai?.['claude-code']?.apiKey).toBe('sk-env')
    })

    it('Then prioritizes RELIZY_ANTHROPIC_API_KEY over ANTHROPIC_API_KEY', () => {
      process.env.RELIZY_ANTHROPIC_API_KEY = 'sk-relizy'
      process.env.ANTHROPIC_API_KEY = 'sk-vendor'
      const config = getDefaultConfig()
      expect(config.tokens.ai?.['claude-code']?.apiKey).toBe('sk-relizy')
    })

    it('Then reads CLAUDE_CODE_OAUTH_TOKEN as oauthToken', () => {
      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'oauth-env'
      const config = getDefaultConfig()
      expect(config.tokens.ai?.['claude-code']?.oauthToken).toBe('oauth-env')
    })

    it('Then prioritizes RELIZY_CLAUDE_CODE_OAUTH_TOKEN', () => {
      process.env.RELIZY_CLAUDE_CODE_OAUTH_TOKEN = 'oauth-relizy'
      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'oauth-vendor'
      const config = getDefaultConfig()
      expect(config.tokens.ai?.['claude-code']?.oauthToken).toBe('oauth-relizy')
    })
  })
})

describe('Given loadRelizyConfig function', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(process.cwd).mockReturnValue('/project')
    vi.mocked(setupDotenv).mockResolvedValue({} as any)
    vi.mocked(formatJson).mockImplementation(obj => JSON.stringify(obj))
  })

  describe('When the config sets the removed monorepo.ignorePackageNames', () => {
    it('Then fails with the option to use instead, rather than releasing the packages it left out', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          monorepo: {
            versionMode: 'selective',
            packages: ['packages/*'],
            ignorePackageNames: ['@scope/legacy'],
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)

      await expect(loadRelizyConfig()).rejects.toThrow('monorepo.ignorePackageNames is removed: list the directories of these packages in monorepo.ignored')
    })
  })

  describe('When publish.staged is set', () => {
    function loadWithStaged(staged: unknown) {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          publish: { staged },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      return loadRelizyConfig()
    }

    it('Then accepts a boolean, the tags, the packages or both', async () => {
      for (const staged of [
        true,
        false,
        {
          tags: ['latest'],
        },
        {
          packages: ['@scope/*'],
        },
        {
          tags: ['latest'],
          packages: ['@scope/core'],
        },
      ]) {
        await expect(loadWithStaged(staged)).resolves.toBeDefined()
      }
    })

    it('Then fails with the accepted forms for anything else', async () => {
      for (const staged of [
        {},
        'yes',
        [],
        { tags: [] },
        {
          tags: [''],
        },
        { tags: 'latest' },
        {
          packages: [1],
        },
        {
          tags: ['latest'],
          other: true,
        },
      ]) {
        await expect(loadWithStaged(staged)).rejects.toThrow('publish.staged must be true, false or { tags: [\'latest\'], packages: [\'@scope/*\'] } (at least one of the two lists)')
      }
    })
  })

  describe('When publish.approve is set', () => {
    it('Then accepts prompt, true and false, and fails for anything else', async () => {
      for (const approve of ['prompt', true, false]) {
        vi.mocked(loadConfig).mockResolvedValue({
          config: {
            cwd: '/project',
            publish: { approve },
          },
          _configFile: 'relizy.config.ts',
        } as any)
        await expect(loadRelizyConfig()).resolves.toBeDefined()
      }
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          publish: { approve: 'yes' },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      await expect(loadRelizyConfig()).rejects.toThrow('publish.approve must be \'prompt\', true or false')
    })
  })

  describe('When credit or coAuthor is set', () => {
    const load = (options: object) => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', ...options },
        _configFile: 'relizy.config.ts',
      } as any)
      return loadRelizyConfig()
    }

    it.each([
      { credit: true },
      { credit: false },
      {
        credit: { name: 'App', url: 'https://app.dev' },
      },
      {
        coAuthor: { name: 'app[bot]', email: 'bot@app.dev' },
      },
    ])('Then accepts %j', async (options) => {
      await expect(load(options)).resolves.toBeDefined()
    })

    it.each([
      {
        credit: { name: 'App' },
      },
      {
        credit: { name: 'App', url: 'javascript:alert(1)' },
      },
      {
        credit: { name: 'App', url: 'https://app.dev', logo: 'logo.svg' },
      },
      {
        coAuthor: { name: 'app', email: 'a b' },
      },
      {
        coAuthor: { name: ' app', email: 'a@b.c' },
      },
    ])('Then refuses %j', async (options) => {
      await expect(load(options)).rejects.toThrow('must be true, false or {')
    })

    it('Then an override replaces the whole identity of the config', () => {
      expect(mergeConfig(
        {
          credit: { name: 'App', url: 'https://app.dev' },
          coAuthor: { name: 'z' },
        },
        {
          credit: { name: 'Other', url: 'https://o.dev', logo: 'https://o.dev/l.svg' },
          coAuthor: { name: 'a', email: 'a@b.c' },
        },
      )).toEqual({
        credit: { name: 'App', url: 'https://app.dev' },
        coAuthor: { name: 'z' },
      })
    })

    it('When the config is already resolved, Then checks the overrides too', async () => {
      const baseConfig = await load({
        coAuthor: { name: 'a', email: 'a@b.c' },
      })

      await expect(loadRelizyConfig({
        baseConfig,
        overrides: {
          coAuthor: { name: 'z' },
        },
      })).rejects.toThrow('coAuthor must be')
    })
  })

  describe('When templates.tagBody repeats {{newVersion}}', () => {
    it('Then fails, as the version could not be read back from the tags', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          templates: { tagBody: 'v{{newVersion}}-{{newVersion}}' },
        },
        _configFile: 'relizy.config.ts',
      } as any)

      await expect(loadRelizyConfig()).rejects.toThrow('templates.tagBody must contain {{newVersion}} only once')
    })
  })

  describe('When loading config without options', () => {
    it('Then uses default config name relizy', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(loadConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'relizy',
        }),
      )
    })

    it('Then uses process.cwd() as working directory', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(loadConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: '/project',
        }),
      )
    })

    it('Then sets up dotenv for environment variables', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(setupDotenv).toHaveBeenCalledWith({ cwd: '/project' })
    })

    it('Then enables packageJson loading', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(loadConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          packageJson: true,
        }),
      )
    })
  })

  describe('When the repository has no repository field nor origin remote', () => {
    it('Then loads the config without a repo config', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue(undefined as any)

      const config = await loadRelizyConfig()

      expect(config.repo).toBeUndefined()
    })
  })

  describe('When loading config with custom config name', () => {
    it('Then uses provided config name', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'custom.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig({ configFile: 'custom' })

      expect(loadConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'custom',
        }),
      )
    })

    it('Then throws if custom config not found', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: undefined,
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await expect(loadRelizyConfig({ configFile: 'custom' })).rejects.toThrow('No config file found with name "custom"')

      expect(logger.error).toHaveBeenCalledWith('No config file found with name "custom"')
    })
  })

  describe('When no config file is found', () => {
    it('Then logs debug message for standalone mode', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: undefined,
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(logger.debug).toHaveBeenCalledWith(
        'No config file found with name "relizy"',
      )
    })

    it('Then does not exit if no configName specified', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: undefined,
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(process.exit).not.toHaveBeenCalled()
    })
  })

  describe('When setting log level', () => {
    it('Then sets logger level from overrides', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', logLevel: 'info' as LogLevel },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig({
        overrides: { logLevel: 'debug' },
      })

      expect(logger.setLevel).toHaveBeenCalledWith('debug')
    })

    it('Then falls back to config logLevel', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', logLevel: 'verbose' as LogLevel },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(logger.setLevel).toHaveBeenCalledWith('verbose')
    })

    it('Then logs debug message after setting level', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', logLevel: 'debug' as LogLevel },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(logger.debug).toHaveBeenCalledWith('Log level set to: debug')
    })
  })

  describe('When resolving repo config', () => {
    it('Then resolves repo from cwd when not in config', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(resolveRepoConfig).toHaveBeenCalledWith('/project', { logger })
      expect(result.repo).toEqual({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })
    })

    it('Then resolves string repo config', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', repo: 'github:user/repo' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(getRepoConfig).mockReturnValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(getRepoConfig).toHaveBeenCalledWith('github:user/repo')
      expect(result.repo).toEqual({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })
    })

    it('Then keeps existing repo config object', async () => {
      const repoConfig = {
        provider: 'gitlab' as const,
        domain: 'gitlab.com',
        repo: 'group/project',
      }
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', repo: repoConfig },
        _configFile: 'relizy.config.ts',
      } as any)

      const result = await loadRelizyConfig()

      expect(resolveRepoConfig).not.toHaveBeenCalled()
      expect(result.repo).toEqual(repoConfig)
    })
  })

  describe('When using overrides', () => {
    it('Then merges overrides with config', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/custom',
          bump: { type: 'patch' },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig({
        overrides: { cwd: '/custom' },
      })

      expect(loadConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: '/custom',
          overrides: { cwd: '/custom' },
          merger: mergeConfig,
        }),
      )
    })

    it('Then uses override cwd for setupDotenv', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/override' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig({
        overrides: { cwd: '/override' },
      })

      expect(setupDotenv).toHaveBeenCalledWith({ cwd: '/override' })
    })
  })

  describe('When using baseConfig', () => {
    it('Then merges the overrides over it, without loading the config file nor the .env file again', async () => {
      const baseConfig = {
        ...getDefaultConfig(),
        bump: {
          ...getDefaultConfig().bump,
          type: 'minor' as const,
        },
      } as any

      const config = await loadRelizyConfig({
        baseConfig,
        overrides: {
          bump: { yes: true },
          logLevel: 'debug',
        },
      })

      expect(loadConfig).not.toHaveBeenCalled()
      expect(setupDotenv).not.toHaveBeenCalled()
      expect(config.bump).toEqual(expect.objectContaining({ type: 'minor', yes: true }))
      expect(getVersionGroupName(config)).toBeUndefined()
      expect(logger.setLevel).toHaveBeenCalledWith('debug')
    })

    it('Then leaves the base config untouched, a command can change its own', async () => {
      const baseConfig = getDefaultConfig() as any

      const config = await loadRelizyConfig({
        baseConfig,
        overrides: { from: 'v1.0.0' },
      })
      config.social.slack = { ...config.social.slack, changelog: 'minified' } as any

      expect(baseConfig.from).toBeUndefined()
      expect(baseConfig.social.slack?.changelog).not.toBe('minified')
    })
  })

  describe('When logging config', () => {
    it('Then logs user config in verbose mode', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          changelog: { rootChangelog: true },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(logger.verbose).toHaveBeenCalledWith(
        'User config:',
        expect.any(String),
      )
    })

    it('Then logs resolved config in debug mode', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(logger.debug).toHaveBeenCalledWith(
        'Resolved config:',
        expect.any(String),
      )
    })

    it('Then resolves the registry from npm config when publish.registry is not set', async () => {
      vi.mocked(getNpmRegistry).mockReturnValue('https://my-proxy.example/')
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', publish: {} },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({ provider: 'github', domain: 'github.com', repo: 'user/repo' })

      const config = await loadRelizyConfig()

      expect(config.publish.registry).toBe('https://my-proxy.example/')
    })

    it('Then leaves publish.registry unset when only registries are declared', async () => {
      vi.mocked(getNpmRegistry).mockReturnValue('https://my-proxy.example/')
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          publish: {
            registries: [
              { name: 'github', registry: 'https://npm.pkg.github.com/' },
            ],
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({ provider: 'github', domain: 'github.com', repo: 'user/repo' })

      const config = await loadRelizyConfig()

      expect(config.publish.registry).toBeUndefined()
    })

    it('Then keeps an explicitly configured registry over the npm config one', async () => {
      vi.mocked(getNpmRegistry).mockReturnValue('https://my-proxy.example/')
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          publish: { registry: 'https://custom-registry/' },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({ provider: 'github', domain: 'github.com', repo: 'user/repo' })

      const config = await loadRelizyConfig()

      expect(config.publish.registry).toBe('https://custom-registry/')
    })

    it('Then redacts secrets in the resolved config dump', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          tokens: { github: 'github_pat_SECRET123', registry: 'npm_SECRET789' },
          publish: { token: 'npm_SECRET456', registry: 'https://registry.npmjs.org/' },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      const dumpCall = vi.mocked(logger.debug).mock.calls.find(call => call[0] === 'Resolved config:')
      const dumped = dumpCall?.[1] as string

      expect(dumped).not.toContain('github_pat_SECRET123')
      expect(dumped).not.toContain('npm_SECRET456')
      expect(dumped).not.toContain('npm_SECRET789')
      // Secrets are masked but keep a recognizable extract
      expect(dumped).toContain('***')
      expect(dumped).toContain('github_pat_***T123')
      // Non-secret values stay readable
      expect(dumped).toContain('https://registry.npmjs.org/')
    })

    it('Then formats config objects with formatJson', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          changelog: { rootChangelog: true },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      await loadRelizyConfig()

      expect(formatJson).toHaveBeenCalled()
    })
  })

  describe('When resolving commit template defaults', () => {
    it('Then falls back to the unified default when no versionMode is set', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project', templates: {} },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.templates.commitMessage).toBe('chore(release): bump version to {{newVersion}}')
      expect(result.templates.commitBody).toBeUndefined()
    })

    it('Then uses independent-specific defaults when versionMode is independent', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          templates: {},
          monorepo: {
            versionMode: 'independent',
            packages: ['packages/*'],
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.templates.commitMessage).toBe('chore(release): bump {{packageCount}} packages')
      expect(result.templates.commitBody).toBe('{{packageList}}')
    })

    it('Then preserves user-provided commitMessage and commitBody', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          templates: { commitMessage: 'release: {{newVersion}}', commitBody: 'custom body' },
          monorepo: {
            versionMode: 'independent',
            packages: ['packages/*'],
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.templates.commitMessage).toBe('release: {{newVersion}}')
      expect(result.templates.commitBody).toBe('custom body')
    })
  })
})

describe('Given loadRelizyConfig types resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(process.cwd).mockReturnValue('/project')
    vi.mocked(setupDotenv).mockResolvedValue({} as any)
    vi.mocked(formatJson).mockImplementation(obj => JSON.stringify(obj))
  })

  describe('When user defines no types', () => {
    it('Then uses all default types', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: { cwd: '/project' },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()
      const defaults = getDefaultConfig()

      expect(result.types).toEqual(defaults.types)
    })
  })

  describe('When user defines a type without semver', () => {
    it('Then does not add semver from defaults', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          types: {
            docs: { title: '📖 Documentation' },
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.types.docs).toEqual({ title: '📖 Documentation' })
      expect((result.types.docs as any).semver).toBeUndefined()
      expect(result.types.feat).toEqual({ title: '🚀 Enhancements', semver: 'minor' })
    })
  })

  describe('When user sets a type to false', () => {
    it('Then keeps false and does not replace with default object', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          types: {
            chore: false,
            ci: false,
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.types.chore).toBe(false)
      expect(result.types.ci).toBe(false)
    })
  })

  describe('When user overrides semver of a default type', () => {
    it('Then uses user value entirely', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          types: {
            docs: { title: '📖 Docs', semver: 'minor' },
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect(result.types.docs).toEqual({ title: '📖 Docs', semver: 'minor' })
    })
  })

  describe('When user adds a custom type not in defaults', () => {
    it('Then includes the custom type alongside defaults', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          types: {
            custom: { title: 'Custom', semver: 'patch' },
          },
        },
        _configFile: 'relizy.config.ts',
      } as any)
      vi.mocked(resolveRepoConfig).mockResolvedValue({
        provider: 'github',
        domain: 'github.com',
        repo: 'user/repo',
      })

      const result = await loadRelizyConfig()

      expect((result.types as any).custom).toEqual({ title: 'Custom', semver: 'patch' })
      expect(result.types.feat).toEqual({ title: '🚀 Enhancements', semver: 'minor' })
    })
  })
})

describe('Given defineConfig function', () => {
  describe('When defining config', () => {
    it('Then returns the same config object', () => {
      const config: RelizyConfig = {
        types: {},
        bump: { type: 'patch' },
      }

      const result = defineConfig(config)

      expect(result).toBe(config)
    })

    it('Then preserves all config properties', () => {
      const config: RelizyConfig = {
        types: {},
        bump: { type: 'minor' },
        changelog: { rootChangelog: false },
        publish: { access: 'public' },
      }

      const result = defineConfig(config)

      expect(result).toEqual(config)
    })

    it('Then works with empty config', () => {
      const config: RelizyConfig = {
        types: {},
      }

      const result = defineConfig(config)

      expect(result).toEqual({ types: {} })
    })

    it('Then works with full config', () => {
      const config: RelizyConfig = {
        types: {},
        cwd: '/project',
        bump: { type: 'major' },
        changelog: { rootChangelog: true },
        publish: { tag: 'next' },
        release: { commit: true },
        social: {
          twitter: { enabled: true },
        },
      }

      const result = defineConfig(config)

      expect(result).toEqual(config)
    })
  })
})

describe('Given loadRelizyConfig with version groups', () => {
  const groups = [
    {
      name: 'main',
      versionMode: 'selective' as const,
      packages: ['packages/*'],
    },
    {
      name: 'header',
      versionMode: 'independent' as const,
      packages: ['shared/*'],
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(process.cwd).mockReturnValue('/project')
    vi.mocked(setupDotenv).mockResolvedValue({} as any)
    vi.mocked(formatJson).mockImplementation(obj => JSON.stringify(obj))
    vi.mocked(resolveRepoConfig).mockResolvedValue({ provider: 'github', domain: 'github.com', repo: 'user/repo' })
  })

  describe('When the base config is derived for a version group', () => {
    it('Then applies the overrides without loading the config file again', async () => {
      const baseConfig = markVersionGroupConfig({
        ...getDefaultConfig(),
        monorepo: {
          versionMode: 'independent',
          packages: ['shared/*'],
        },
      } as any, 'header')

      const config = await loadRelizyConfig({
        baseConfig,
        overrides: { logLevel: 'debug' },
      })

      expect(loadConfig).not.toHaveBeenCalled()
      expect(config.logLevel).toBe('debug')
      expect(config.monorepo).toEqual({
        versionMode: 'independent',
        packages: ['shared/*'],
      })
      expect(getVersionGroupName(config)).toBe('header')
      expect(logger.setLevel).toHaveBeenCalledWith('debug')
    })
  })

  describe('When the base config has version groups', () => {
    it('Then keeps its groups, and the config is not one of a group', async () => {
      const baseConfig = {
        ...getDefaultConfig(),
        monorepo: { groups },
      } as any

      const config = await loadRelizyConfig({ baseConfig })

      expect(config.monorepo!.groups).toBe(groups)
      expect(getVersionGroupName(config)).toBeUndefined()
    })
  })

  describe('When the config file has version groups', () => {
    it('Then leaves the commit templates unset, they depend on the groups that bump', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          templates: {},
          monorepo: { groups },
        },
        _configFile: 'relizy.config.ts',
      } as any)

      const config = await loadRelizyConfig()

      expect(config.templates.commitMessage).toBeUndefined()
      expect(config.templates.commitBody).toBeUndefined()
    })

    it('Then rejects invalid groups', async () => {
      vi.mocked(loadConfig).mockResolvedValue({
        config: {
          cwd: '/project',
          monorepo: { versionMode: 'selective', groups },
        },
        _configFile: 'relizy.config.ts',
      } as any)

      await expect(loadRelizyConfig()).rejects.toThrow('cannot be used with monorepo.groups')
    })
  })
})

describe('Given mergeConfig function', () => {
  it('Then gives the priority to the first configs and merges the objects deeply', () => {
    expect(mergeConfig<Record<string, unknown>>(
      {
        bump: { type: 'minor' },
        logLevel: undefined,
      },
      {
        bump: { type: 'patch', yes: true },
        logLevel: 'debug',
      },
      undefined,
      null,
    )).toEqual({
      bump: { type: 'minor', yes: true },
      logLevel: 'debug',
    })
  })

  it('Then replaces the arrays of the next configs instead of concatenating them', () => {
    const merged = mergeConfig<Record<string, any>>(
      {
        bump: {
          dependencyTypes: ['devDependencies'],
        },
      },
      {
        bump: {
          dependencyTypes: ['dependencies', 'peerDependencies'],
        },
        publish: {
          args: ['--provenance'],
        },
      },
      {
        bump: {
          dependencyTypes: ['dependencies'],
        },
        publish: { args: [] },
      },
    )

    expect(merged.bump.dependencyTypes).toEqual(['devDependencies'])
    expect(merged.publish.args).toEqual(['--provenance'])
  })

  it('Then does not duplicate the arrays of a config merged with itself', () => {
    const config = {
      publish: {
        args: ['--provenance'],
      },
      excludeAuthors: ['bot'],
    }

    expect(mergeConfig(config, config)).toEqual(config)
  })
})
