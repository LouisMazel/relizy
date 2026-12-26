import type { TweetSection } from '../../types'
import { logger } from '@maz-ui/node'
import { vi } from 'vitest'
import { socialVariables } from '../../../tests/mocks'
import { fitTweetSections, formatTweetMessage, getTweetLength, getTwitterCredentials, postReleaseToTwitter } from '../twitter'

logger.setLevel = vi.fn()

describe('Given getTwitterCredentials function', () => {
  describe('When all credentials are provided in socialCredentials', () => {
    it('Then returns complete credentials from socialCredentials', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'social-key',
          apiKeySecret: 'social-secret',
          accessToken: 'social-token',
          accessTokenSecret: 'social-token-secret',
        },
        tokenCredentials: {
          apiKey: 'token-key',
          apiKeySecret: 'token-secret',
          accessToken: 'token-token',
          accessTokenSecret: 'token-token-secret',
        },
      })

      expect(result).toEqual({
        apiKey: 'social-key',
        apiKeySecret: 'social-secret',
        accessToken: 'social-token',
        accessTokenSecret: 'social-token-secret',
      })
    })
  })

  describe('When credentials are split between socialCredentials and tokenCredentials', () => {
    it('Then prioritizes socialCredentials over tokenCredentials', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'social-key',
          apiKeySecret: 'social-secret',
        },
        tokenCredentials: {
          accessToken: 'token-token',
          accessTokenSecret: 'token-token-secret',
        },
      })

      expect(result).toEqual({
        apiKey: 'social-key',
        apiKeySecret: 'social-secret',
        accessToken: 'token-token',
        accessTokenSecret: 'token-token-secret',
      })
    })

    it('Then falls back to tokenCredentials for missing socialCredentials', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'social-key',
        },
        tokenCredentials: {
          apiKey: 'token-key',
          apiKeySecret: 'token-secret',
          accessToken: 'token-token',
          accessTokenSecret: 'token-token-secret',
        },
      })

      expect(result).toEqual({
        apiKey: 'social-key',
        apiKeySecret: 'token-secret',
        accessToken: 'token-token',
        accessTokenSecret: 'token-token-secret',
      })
    })
  })

  describe('When only tokenCredentials are provided', () => {
    it('Then returns credentials from tokenCredentials', () => {
      const result = getTwitterCredentials({
        tokenCredentials: {
          apiKey: 'token-key',
          apiKeySecret: 'token-secret',
          accessToken: 'token-token',
          accessTokenSecret: 'token-token-secret',
        },
      })

      expect(result).toEqual({
        apiKey: 'token-key',
        apiKeySecret: 'token-secret',
        accessToken: 'token-token',
        accessTokenSecret: 'token-token-secret',
      })
    })
  })

  describe('When credentials are incomplete', () => {
    it('Then returns null when apiKey is missing', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
      })

      expect(result).toBeNull()
    })

    it('Then returns null when apiKeySecret is missing', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'key',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
      })

      expect(result).toBeNull()
    })

    it('Then returns null when accessToken is missing', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessTokenSecret: 'token-secret',
        },
      })

      expect(result).toBeNull()
    })

    it('Then returns null when accessTokenSecret is missing', () => {
      const result = getTwitterCredentials({
        socialCredentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
        },
      })

      expect(result).toBeNull()
    })

    it('Then returns null when all credentials are missing', () => {
      const result = getTwitterCredentials({
        socialCredentials: {},
        tokenCredentials: {},
      })

      expect(result).toBeNull()
    })
  })

  describe('When no credentials are provided', () => {
    it('Then returns null for undefined socialCredentials', () => {
      const result = getTwitterCredentials({
        tokenCredentials: undefined,
      })

      expect(result).toBeNull()
    })

    it('Then returns null for both undefined', () => {
      const result = getTwitterCredentials({})

      expect(result).toBeNull()
    })
  })
})

describe('Given getTweetLength function', () => {
  it('Then counts the Latin characters as 1', () => {
    expect(getTweetLength('Fix the menu (é, ü, ß)')).toBe(22)
  })

  it('Then counts every URL as 23 characters', () => {
    expect(getTweetLength('See https://github.com/LouisMazel/relizy/releases/tag/v2.0.0 and http://a.b')).toBe(4 + 23 + 5 + 23)
  })

  it('Then counts an emoji as 2 characters, whatever its sequence', () => {
    expect(getTweetLength('📣')).toBe(2)
    expect(getTweetLength('👨‍👩‍👧')).toBe(2)
    expect(getTweetLength('👍🏽')).toBe(2)
  })

  it('Then counts the CJK characters as 2', () => {
    expect(getTweetLength('リリース')).toBe(8)
  })
})

describe('Given formatTweetMessage function', () => {
  describe('When all placeholders are provided', () => {
    it('Then replaces all placeholders correctly', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}}\n{{changelog}}\n{{releaseUrl}}\n{{changelogUrl}}',
        changelog: 'Bug fixes',
        postMaxLength: 280,
        variables: socialVariables({
          projectName: 'my-package',
          newVersion: '1.0.0',
          releaseUrl: 'https://github.com/user/repo/releases/tag/v1.0.0',
          changelogUrl: 'https://github.com/user/repo/blob/main/CHANGELOG.md',
        }),
      })

      expect(result).toContain('my-package')
      expect(result).toContain('1.0.0')
      expect(result).toContain('Bug fixes')
      expect(result).toContain('https://github.com/user/repo/releases/tag/v1.0.0')
      expect(result).toContain('https://github.com/user/repo/blob/main/CHANGELOG.md')
    })

    it('Then formats with default template', () => {
      const result = formatTweetMessage({
        template: '📣 {{projectName}} {{newVersion}} is out!\n\n{{changelog}}\n\n📦 {{releaseUrl}}',
        changelog: 'New features',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'relizy', newVersion: '2.0.0', releaseUrl: 'https://github.com/user/relizy/releases/tag/v2.0.0' }),
      })

      expect(result).toContain('📣 relizy 2.0.0 is out!')
      expect(result).toContain('New features')
      expect(result).toContain('📦 https://github.com/user/relizy/releases/tag/v2.0.0')
    })
  })

  describe('When releaseUrl is not provided', () => {
    it('Then removes releaseUrl placeholder', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}}\n{{releaseUrl}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).not.toContain('{{releaseUrl}}')
      expect(result).toContain('pkg 1.0.0')
    })

    it('Then trims whitespace after removing releaseUrl', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}} {{releaseUrl}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).toBe('pkg 1.0.0')
    })
  })

  describe('When changelogUrl is not provided', () => {
    it('Then removes changelogUrl placeholder', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}}\n{{changelogUrl}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).not.toContain('{{changelogUrl}}')
      expect(result).toContain('pkg 1.0.0')
    })
  })

  describe('When changelog exceeds character limit', () => {
    it('Then truncates changelog to fit in tweet', () => {
      const longChangelog = 'a'.repeat(500)
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}}\n{{changelog}}',
        changelog: longChangelog,
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result.length).toBeLessThanOrEqual(280)
      expect(result).toContain('...')
    })

    it('Then reserves space for template and URLs', () => {
      const result = formatTweetMessage({
        template: '📣 {{projectName}} {{newVersion}}\n{{changelog}}\n{{releaseUrl}}',
        changelog: 'x'.repeat(200),
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'my-awesome-package', newVersion: '1.0.0', releaseUrl: 'https://github.com/user/repo/releases/tag/v1.0.0' }),
      })

      expect(result.length).toBeLessThanOrEqual(280)
    })
  })

  describe('When the URLs are longer than 23 characters', () => {
    it('Then counts each of them as 23 characters, as X does', () => {
      const releaseUrl = 'https://github.com/verylongusername/verylongrepositoryname/releases/tag/v1.0.0-beta.1'
      const changelogUrl = 'https://github.com/verylongusername/verylongrepositoryname/blob/main/CHANGELOG.md'
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}} {{changelog}} {{releaseUrl}} {{changelogUrl}}',
        changelog: 'Long changelog text that goes on and on with many details about the release',
        postMaxLength: 280,
        variables: socialVariables({
          projectName: 'very-long-package-name-that-takes-up-space',
          newVersion: '1.0.0-beta.1',
          releaseUrl,
          changelogUrl,
        }),
      })

      expect(result.length).toBeGreaterThan(280)
      expect(getTweetLength(result)).toBeLessThanOrEqual(280)
      expect(result).toContain(releaseUrl)
      expect(result).toContain(changelogUrl)
      expect(result).not.toContain('...')
    })
  })

  describe('When final message exceeds 280 characters', () => {
    it('Then truncates entire message to 280 chars', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}} {{changelog}} {{releaseUrl}} {{changelogUrl}}',
        changelog: 'Long changelog text that goes on and on with many details about the release',
        postMaxLength: 150,
        variables: socialVariables({
          projectName: 'very-long-package-name-that-takes-up-space',
          newVersion: '1.0.0-beta.1',
          releaseUrl: 'https://github.com/verylongusername/verylongrepositoryname/releases/tag/v1.0.0-beta.1',
          changelogUrl: 'https://github.com/verylongusername/verylongrepositoryname/blob/main/CHANGELOG.md',
        }),
      })

      expect(getTweetLength(result)).toBe(150)
      expect(result).toContain('...')
    })

    it('Then ensures truncated message ends with ellipsis', () => {
      const veryLongText = 'x'.repeat(400)
      const result = formatTweetMessage({
        template: `📣 {{projectName}} {{newVersion}} is out!\n\n{{changelog}}\n\n📦 {{releaseUrl}}\n📃 {{changelogUrl}}`,
        changelog: veryLongText,
        postMaxLength: 280,
        variables: socialVariables({
          projectName: 'pkg',
          changelogUrl: 'https://example.com/changelog',
          releaseUrl: 'https://example.com/releases',
          newVersion: '1.0.0',
        }),
      })

      expect(result).toContain('...')
      expect(getTweetLength(result)).toBe(280)
    })
  })

  describe('When template has multiple instances of same placeholder', () => {
    it('Then replaces every instance of each placeholder', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} v{{newVersion}} - {{projectName}} {{newVersion}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).toBe('pkg v1.0.0 - pkg 1.0.0')
    })
  })

  describe('When changelog is short', () => {
    it('Then uses full changelog without truncation', () => {
      const shortChangelog = 'Fix bug'
      const result = formatTweetMessage({
        template: '{{projectName}} {{newVersion}}: {{changelog}}',
        changelog: shortChangelog,
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).toContain('Fix bug')
      expect(result).not.toContain('...')
    })
  })

  describe('When handling special characters', () => {
    it('Then preserves emojis in template', () => {
      const result = formatTweetMessage({
        template: '📣 {{projectName}} 🎉 {{newVersion}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
      })

      expect(result).toContain('📣')
      expect(result).toContain('🎉')
    })

    it('Then escapes @ mentions in changelog to prevent unintended Twitter mentions', () => {
      const result = formatTweetMessage({
        template: '📣 {{projectName}} {{newVersion}} is out!\n\n{{changelog}}',
        changelog: '- @maz-ui/mcp: Search engine improvements\n- @maz-ui/nuxt: Provide NuxtLink component',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'maz-ui', newVersion: '4.9.0' }),
      })

      expect(result).not.toMatch(/@maz/)
      expect(result).toContain('@\u200Bmaz-ui/mcp')
      expect(result).toContain('@\u200Bmaz-ui/nuxt')
    })

    it('Then handles URLs with special characters', () => {
      const result = formatTweetMessage({
        template: '{{projectName}} {{releaseUrl}}',
        changelog: 'Updates',
        postMaxLength: 280,
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0', releaseUrl: 'https://github.com/user/repo/releases/tag/v1.0.0?tab=readme' }),
      })

      expect(result).toContain('?tab=readme')
    })
  })
})

describe('Given postReleaseToTwitter function', () => {
  const mockTwitterApi = {
    readWrite: {
      v2: {
        tweet: vi.fn(),
      },
    },
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  describe('When posting in dry run mode', () => {
    it('Then logs message without posting', async () => {
      await postReleaseToTwitter({
        template: 'Test tweet',
        changelog: 'Bug fixes',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: true,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg' }),
      })

      const preview = vi.mocked(logger.box).mock.calls[0]![0] as string
      expect(preview).toContain('[dry-run] Twitter post')
      expect(preview).toMatch(/Length: \d+\/280 chars/)
      expect(logger.debug).toHaveBeenCalled()
    })

    it('Then does not call Twitter API in dry run', async () => {
      const mockImport = vi.fn()
      vi.doMock('twitter-api-v2', () => ({
        TwitterApi: mockImport,
      }))

      await postReleaseToTwitter({
        template: 'Test tweet',
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: true,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg' }),
      })

      expect(mockImport).not.toHaveBeenCalled()
    })
  })

  describe('When posting successfully', () => {
    it('Then posts tweet and logs success', async () => {
      mockTwitterApi.readWrite.v2.tweet.mockResolvedValue({
        data: { id: '123456789' },
      })

      vi.doMock('twitter-api-v2', () => ({
        TwitterApi: class {
          constructor() {
            return mockTwitterApi
          }
        },
      }))

      await postReleaseToTwitter({
        template: 'Test tweet',
        changelog: 'Bug fixes',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: false,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg', releaseUrl: 'https://github.com/user/repo/releases/tag/v1.0.0' }),
      })

      expect(logger.debug).toHaveBeenCalledWith('Preparing Twitter post...')
    })
  })

  describe('When using custom message template', () => {
    it('Then uses provided template', async () => {
      await postReleaseToTwitter({
        template: 'Custom: {{projectName}} {{newVersion}}',
        changelog: 'New features',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: true,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '2.0.0', projectName: 'my-pkg' }),
      })

      expect(logger.box).toHaveBeenCalledWith(
        expect.stringContaining('Custom: my-pkg 2.0.0'),
      )
    })
  })

  describe('When Twitter API dependency is missing', () => {
    it('Then throws error with installation instructions', async () => {
      vi.doMock(
        'twitter-api-v2',
        () => { return undefined as any },
      )

      await expect(postReleaseToTwitter({
        template: 'Test tweet',
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: false,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg' }),
      })).rejects.toThrow('Missing dependency: twitter-api-v2')
    })
  })

  describe('When Twitter API call fails', () => {
    it('Then logs error and rethrows', async () => {
      const apiError = new Error('API rate limit exceeded')
      mockTwitterApi.readWrite.v2.tweet.mockRejectedValue(apiError)

      vi.doMock('twitter-api-v2', () => ({
        TwitterApi: class {
          constructor() {
            return mockTwitterApi
          }
        },
      }))

      await expect(postReleaseToTwitter({
        template: 'Test tweet',
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: false,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg' }),
      })).rejects.toThrow('API rate limit exceeded')
    })
  })

  describe('When including URLs in tweet', () => {
    it('Then formats tweet with releaseUrl', async () => {
      await postReleaseToTwitter({
        template: 'Test tweet {{releaseUrl}}',
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: true,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg', releaseUrl: 'https://github.com/user/repo/releases/tag/v1.0.0' }),
      })

      expect(logger.box).toHaveBeenCalledWith(expect.stringContaining('https://github.com'))
    })

    it('Then formats tweet with changelogUrl', async () => {
      await postReleaseToTwitter({
        template: 'Test tweet {{changelogUrl}}',
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: true,
        postMaxLength: 280,
        variables: socialVariables({ newVersion: '1.0.0', projectName: 'pkg', changelogUrl: 'https://github.com/user/repo/blob/main/CHANGELOG.md' }),
      })

      expect(logger.box).toHaveBeenCalledWith(
        expect.stringContaining('CHANGELOG.md'),
      )
    })
  })

  describe('When the API returns a 402 Payment Required', () => {
    it('Then logs the pay-per-use guidance and response body', async () => {
      const apiError: any = new Error('Request failed with code 402')
      apiError.code = 402
      apiError.data = { title: 'PaymentRequired', type: 'CreditsDepleted' }
      apiError.errors = [
        { message: 'Credits depleted' },
      ]
      apiError.rateLimit = { remaining: 0, reset: 1700000000 }

      vi.doMock('twitter-api-v2', () => ({
        TwitterApi: class {
          readWrite = {
            v2: {
              tweet: vi.fn().mockRejectedValue(apiError),
            },
          }
        },
      }))

      const { postReleaseToTwitter: postFresh } = await import('../twitter')

      await expect(postFresh({
        template: '{{changelog}}',
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: false,
        postMaxLength: 280,
      })).rejects.toBe(apiError)

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('pay-per-use model'),
      )
      expect(logger.error).toHaveBeenCalledWith('HTTP code: 402')
      expect(logger.error).toHaveBeenCalledWith(
        'Twitter response body:',
        expect.stringContaining('CreditsDepleted'),
      )
      expect(logger.error).toHaveBeenCalledWith(
        'Twitter errors:',
        expect.stringContaining('Credits depleted'),
      )
      expect(logger.error).toHaveBeenCalledWith(
        'Rate limit info:',
        expect.stringContaining('"remaining": 0'),
      )
    })
  })

  describe('When the API returns a non-402 error without extra metadata', () => {
    it('Then re-throws without logging the pay-per-use warning', async () => {
      const apiError: any = new Error('Request failed with code 500')
      apiError.code = 500

      vi.doMock('twitter-api-v2', () => ({
        TwitterApi: class {
          readWrite = {
            v2: {
              tweet: vi.fn().mockRejectedValue(apiError),
            },
          }
        },
      }))

      const { postReleaseToTwitter: postFresh } = await import('../twitter')

      await expect(postFresh({
        template: '{{changelog}}',
        variables: socialVariables({ projectName: 'pkg', newVersion: '1.0.0' }),
        changelog: 'Updates',
        credentials: {
          apiKey: 'key',
          apiKeySecret: 'secret',
          accessToken: 'token',
          accessTokenSecret: 'token-secret',
        },
        dryRun: false,
        postMaxLength: 280,
      })).rejects.toBe(apiError)

      expect(logger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('pay-per-use'),
      )
      expect(logger.error).toHaveBeenCalledWith('HTTP code: 500')
    })
  })
})

describe('Given fitTweetSections function', () => {
  it('When the highlights are too long, Then each section keeps one, cut on a word', () => {
    const long = 'a very long highlight that never ends and says too much '.repeat(3).trim()
    const result = fitTweetSections([
      {
        title: 'relizy 2.5.0',
        highlights: [long, long],
      },
      {
        title: 'core 2.6.0',
        highlights: [long],
      },
    ], 150)

    expect(result.match(/• /g)).toHaveLength(2)
    expect(result).toContain('…')
    expect(getTweetLength(result)).toBeLessThanOrEqual(150)
  })

  const sections: TweetSection[] = [
    {
      title: 'Maz UI 7.0.0',
      highlights: ['menu: Add a menu', 'Faster builds', 'Fix the dark mode'],
    },
    {
      title: 'Tooling',
      packages: [
        {
          label: '@maz-ui/eslint-config 5.1.0',
          highlights: ['Stop enforcing the catalog'],
        },
        { label: '@maz-ui/upgrade 5.2.1', highlights: [] },
      ],
    },
  ]

  it('Then renders every section with its highlights when they fit', () => {
    expect(fitTweetSections(sections, 280)).toBe([
      'Maz UI 7.0.0',
      '• menu: Add a menu',
      '• Faster builds',
      '• Fix the dark mode',
      '',
      'Tooling',
      '• @\u200Bmaz-ui/eslint-config 5.1.0: Stop enforcing the catalog',
      '• @\u200Bmaz-ui/upgrade 5.2.1',
    ].join('\n'))
  })

  it('Then keeps the version lines first, the highlights of the first section next', () => {
    const result = fitTweetSections(sections, 110)

    expect(getTweetLength(result)).toBeLessThanOrEqual(110)
    expect(result).toContain('Maz UI 7.0.0\n• menu: Add a menu')
    expect(result).toContain('• @\u200Bmaz-ui/eslint-config 5.1.0')
    expect(result).toContain('• @\u200Bmaz-ui/upgrade 5.2.1')
    expect(result).not.toContain('Stop enforcing the catalog')
  })

  it('Then collapses the packages of an independent group when they do not fit', () => {
    const result = fitTweetSections(sections, 40)

    expect(result).toBe('Maz UI 7.0.0\n\nTooling: 2 packages')
  })

  it('Then collapses the packages without group title', () => {
    expect(fitTweetSections([
      { packages: sections[1]!.packages },
    ], 15)).toBe('2 packages')
  })
})

describe('Given formatTweetMessage function with the sections of several versions', () => {
  it('Then fits them in the post, URLs included', () => {
    const result = formatTweetMessage({
      template: '📣 {{releaseTitle}}\n\n{{changelog}}\n\n{{releaseUrl}}\n{{changelogUrl}}',
      variables: socialVariables({
        releaseTitle: 'New releases of maz-ui',
        newVersion: '',
        releaseUrl: 'https://github.com/LouisMazel/maz-ui/releases/tag/v7.0.0',
        changelogUrl: 'https://maz-ui.com/changelog',
      }),
      changelog: [
        {
          title: 'Maz UI 7.0.0',
          highlights: Array.from({ length: 20 }, (_, index) => `A long highlight number ${index} about the components`),
        },
        {
          title: 'Tooling',
          packages: [
            {
              label: '@maz-ui/eslint-config 5.1.0',
              highlights: ['Stop enforcing the catalog'],
            },
          ],
        },
      ],
      postMaxLength: 280,
    })

    expect(getTweetLength(result)).toBeLessThanOrEqual(280)
    expect(result.startsWith('📣 New releases of maz-ui\n\nMaz UI 7.0.0\n• A long highlight number 0')).toBe(true)
    expect(result).toContain('Tooling\n• @\u200Bmaz-ui/eslint-config 5.1.0')
    expect(result.endsWith('https://github.com/LouisMazel/maz-ui/releases/tag/v7.0.0\nhttps://maz-ui.com/changelog')).toBe(true)
  })
})
