import type { LogLevel } from '@maz-ui/node'
import type { DeepPartial } from '@maz-ui/utils/ts-helpers/DeepPartial'
import type { ReleaseType } from 'semver'
import type { AIConfig, BumpConfig, ChangelogConfig, CommitlintConfig, HookConfig, MergePreviewConfig, MonorepoConfig, PrCommentConfig, PublishConfig, ReleaseConfig, RelizyConfig, SocialChangelog, SocialConfig, StagedPublishing, SyncConfig, SyncRule, TeamsCardsMode } from '../types'
import { extname, isAbsolute, resolve } from 'node:path'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { formatJson } from '@maz-ui/utils/helpers/formatJson'
import { getEnvForgeToken, getEnvNpmToken, getGhCliToken, getGlabCliToken, getRepoConfig, isInCI, redactSecrets, resolveRepoConfig } from '@relizy/core'

import { loadConfig, setupDotenv } from 'c12'
import { createDefu } from 'defu'
import { DEFAULT_RELEASE_COMMIT_MESSAGES } from './format'
import { getVersionGroupName, markVersionGroupConfig, validateVersionGroups } from './groups'
import { chainHooks } from './hook-chain'
import { detectPackageManager, getNpmRegistry } from './npm-registry'
import { getOwnImportAliases } from './own-version'
import { getProfile, getProfileOptions, isPlainObject, ProfileConflictError, validateProfiles } from './profiles'
import { validateReleaseNotes } from './release-notes/options'

/**
 * @param cwd - Root of the project, where the package manager is detected
 */
export function getDefaultConfig(cwd = process.cwd()) {
  return {
    cwd,
    types: {
      feat: { title: '🚀 Enhancements', semver: 'minor' },
      perf: { title: '🔥 Performance', semver: 'patch' },
      fix: { title: '🩹 Fixes', semver: 'patch' },
      refactor: { title: '💅 Refactors', semver: 'patch' },
      docs: { title: '📖 Documentation', semver: 'patch' },
      build: { title: '📦 Build', semver: 'patch' },
      types: { title: '🌊 Types', semver: 'patch' },
      chore: { title: '🏡 Chore' },
      examples: { title: '🏀 Examples' },
      test: { title: '✅ Tests' },
      style: { title: '🎨 Styles' },
      ci: { title: '🤖 CI' },
    } as NonNullable<RelizyConfig['types']>,
    includeDepsCommits: false,
    templates: {
      // commitMessage & commitBody are resolved dynamically in loadRelizyConfig based on monorepo.versionMode.
      commitMessage: undefined as string | undefined,
      commitBody: undefined as string | undefined,
      tagMessage: 'Bump version to {{newVersion}}',
      tagBody: 'v{{newVersion}}',
      emptyChangelogContent: 'No relevant changes for this release',
      twitterMessage: '📣 {{releaseTitle}}\n\n{{changelog}}\n\n{{releaseUrl}}\n{{changelogUrl}}',
      slackMessage: undefined, // Use rich blocks format by default (no template)
      changelogTitle: '{{oldVersion}}...{{newVersion}}',
    },
    excludeAuthors: [],
    noAuthors: false,
    bump: {
      type: 'release' satisfies ReleaseType,
      clean: true,
      dependencyTypes: ['dependencies'],
      yes: false,
      capZeroMajor: true,
      outOfRangePeers: 'bump',
      dependents: 'out-of-range',
    } as Required<Omit<BumpConfig, 'preid' | 'suffix'>>,
    changelog: {
      rootChangelog: true,
      includeCommitBody: true,
      groupByPr: false,
    } as Required<Omit<ChangelogConfig, 'groupByPr'>> & Pick<ChangelogConfig, 'groupByPr'>,
    monorepo: {
      privatePackages: 'ignore',
    } as MonorepoConfig,
    publish: {
      args: [] as string[],
      // registry is intentionally left undefined: it is resolved later from the
      // user's npm config / .npmrc (see resolveConfig) so a custom registry
      // (e.g. a corporate proxy) is honored instead of forcing the public one.
      safetyCheck: true,
      safetyCheckTimeout: 15000,
      // Annotated as `boolean` (not the inferred `false` literal) so the resolved
      // config type stays assignable to true when overridden by config/CLI.
      skipExistingVersions: false as boolean,
      checkWorkspaceDependencies: true as boolean,
      staged: false as StagedPublishing,
      approve: 'prompt' as 'prompt' | boolean,
      packageManager: detectPackageManager(cwd),
    } satisfies PublishConfig,
    tokens: {
      registry: getEnvNpmToken(),
      gitlab: getEnvForgeToken('gitlab'),
      github: getEnvForgeToken('github'),
      twitter: {
        apiKey:
          process.env.RELIZY_TWITTER_API_KEY
          || process.env.TWITTER_API_KEY,
        apiKeySecret:
          process.env.RELIZY_TWITTER_API_KEY_SECRET
          || process.env.TWITTER_API_KEY_SECRET,
        accessToken:
          process.env.RELIZY_TWITTER_ACCESS_TOKEN
          || process.env.TWITTER_ACCESS_TOKEN,
        accessTokenSecret:
          process.env.RELIZY_TWITTER_ACCESS_TOKEN_SECRET
          || process.env.TWITTER_ACCESS_TOKEN_SECRET,
      },
      slack:
        process.env.RELIZY_SLACK_TOKEN
        || process.env.SLACK_TOKEN,
      ai: {
        'claude-code': {
          apiKey:
            process.env.RELIZY_ANTHROPIC_API_KEY
            || process.env.ANTHROPIC_API_KEY,
          oauthToken:
            process.env.RELIZY_CLAUDE_CODE_OAUTH_TOKEN
            || process.env.CLAUDE_CODE_OAUTH_TOKEN,
        },
      },
    },
    scopeMap: {},
    coAuthor: true as NonNullable<RelizyConfig['coAuthor']>,
    credit: true as NonNullable<RelizyConfig['credit']>,
    release: {
      canary: false,
      commit: true,
      publish: true,
      changelog: true,
      releaseNotes: true,
      push: true,
      clean: true,
      providerRelease: true,
      noVerify: false,
      gitTag: true,
      social: true,
      prComment: true,
      sync: true,
      // No `status`: an `auto` flag must tell a project that says nothing from one that says `false`
      report: { github: true },
    } as Required<Omit<ReleaseConfig, 'report'>> & Pick<ReleaseConfig, 'report'>,
    commitlint: {
      packages: [],
      scopes: [],
      rules: {},
      customRules: {},
      ignores: [],
      defaultIgnores: true,
      title: 'auto',
      changelogLinter: 'auto',
    } as Required<Omit<CommitlintConfig, 'helpUrl'>> & Pick<CommitlintConfig, 'helpUrl'>,
    social: {
      twitter: {
        enabled: false,
        onlyStable: true,
        postMaxLength: 280,
      } satisfies SocialConfig['twitter'],
      slack: {
        enabled: false,
        onlyStable: true,
        changelog: 'summary' as SocialChangelog,
        noAuthors: false,
        noPackages: false,
      } satisfies Omit<SocialConfig['slack'], 'channel'>,
      teams: {
        enabled: false,
        onlyStable: true,
        cards: 'version' as TeamsCardsMode,
        changelog: 'none' as SocialChangelog,
        locale: 'en-US',
      } satisfies SocialConfig['teams'],
    },
    prComment: {
      mode: 'update',
    } as Required<PrCommentConfig>,
    sync: {
      rules: [] as SyncRule[],
      mode: 'push',
      message: 'chore(release): sync {{target}} with {{source}}',
    } as Required<SyncConfig>,
    mergePreview: {
      comment: true,
      check: false,
      commitlint: false,
      squash: 'auto',
    } as Required<MergePreviewConfig>,
    ai: {
      provider: 'claude-code',
      language: 'en',
      fallback: 'raw',
      onlyStable: true,
      providers: {
        'claude-code': {
          model: 'haiku',
        },
      },
      includeDiff: false,
      includePrDescription: false,
      changelog: { enabled: false },
      providerRelease: { enabled: false },
      releaseNotes: { enabled: false },
      social: {
        twitter: { enabled: false },
        slack: { enabled: false },
        teams: { enabled: false },
      },
    } as AIConfig & Required<Pick<AIConfig, 'language'>>,
    releaseNotes: false as NonNullable<RelizyConfig['releaseNotes']>,
    logLevel: 'default' as LogLevel,
    safetyCheck: true,
    detectRewrittenTags: true,
  }
}

/**
 * Resolves default commit templates based on the monorepo `versionMode`.
 * - `independent` (no user override): title = `chore(release): bump {{packageCount}} packages`, body = `{{packageList}}`.
 * - Other modes (no user override): title = `chore(release): bump version to {{newVersion}}`, no body.
 * - Version groups (`monorepo.groups`): left unset, they depend on the groups that bump (see `createCommitAndTags`).
 * If the user set `templates.commitMessage` or `templates.commitBody`, their values are preserved.
 */
function resolveTemplateDefaults(config: ResolvedConfig): void {
  const templates = config.templates ?? (config.templates = {} as typeof config.templates)

  if (config.monorepo?.groups) {
    return
  }

  const isIndependent = config.monorepo?.versionMode === 'independent'

  if (templates.commitMessage === undefined) {
    templates.commitMessage = isIndependent
      ? DEFAULT_RELEASE_COMMIT_MESSAGES.packages
      : DEFAULT_RELEASE_COMMIT_MESSAGES.version

    if (isIndependent && templates.commitBody === undefined) {
      templates.commitBody = '{{packageList}}'
    }
  }
}

/**
 * A config option that stops the config from loading: removed in relizy 2 and
 * that cannot be ignored silently, or with a value relizy cannot work with
 */
export class ConfigOptionError extends Error {
  constructor(readonly option: string, message: string) {
    super(message)
    this.name = 'ConfigOptionError'
  }
}

/**
 * Options removed in relizy 2 that cannot be ignored silently: the packages
 * they left out would be released
 */
function assertNoRemovedOptions(config: ResolvedConfig): void {
  if ((config.monorepo as { ignorePackageNames?: unknown } | undefined)?.ignorePackageNames !== undefined) {
    throw new ConfigOptionError('monorepo.ignorePackageNames', 'monorepo.ignorePackageNames is removed: list the directories of these packages in monorepo.ignored (path globs, as monorepo.packages). See https://relizy.dev/guide/migration-v2#removed-ignorepackagenames')
  }
}

/**
 * The version of a repository tag is read back between the text before and the
 * text after `{{newVersion}}` in `templates.tagBody`: a template that repeats it
 * would create tags relizy cannot find again
 */
function assertValidTagBody(config: ResolvedConfig): void {
  const tagBody = config.templates?.tagBody

  if (typeof tagBody === 'string' && tagBody.split('{{newVersion}}').length > 2) {
    throw new ConfigOptionError('templates.tagBody', `templates.tagBody must contain {{newVersion}} only once, to read the version back from the tags: "${tagBody}"`)
  }
}

/**
 * Each rule of `sync.rules` names the released branch (`from`) and the
 * branches to merge it into (`to`): a rule without them would sync nothing, or
 * every branch
 */
function assertValidSyncRules(config: ResolvedConfig): void {
  const rules: unknown = config.sync?.rules ?? []

  if (!Array.isArray(rules)) {
    throw new ConfigOptionError('sync.rules', 'sync.rules must be a list of rules: [{ from: \'main\', to: [\'develop\'] }]')
  }

  rules.forEach((rule: Partial<SyncRule>, index) => {
    const path = `sync.rules[${index}]`

    if (typeof rule?.from !== 'string' || !rule.from) {
      throw new ConfigOptionError(`${path}.from`, `${path}.from must be the released branch, a name or a glob: { from: 'main', to: ['develop'] }`)
    }
    if (!Array.isArray(rule.to) || rule.to.length === 0 || rule.to.some(branch => typeof branch !== 'string' || !branch)) {
      throw new ConfigOptionError(`${path}.to`, `${path}.to must list the branches to merge "${rule.from}" into: { from: '${rule.from}', to: ['develop'] }`)
    }
  })
}

/**
 * `publish.staged` is `true`, `false` or `{ tags, packages }` with at least
 * one list of non-empty strings: an empty object would stage everything by
 * mistake
 */
function assertValidStaged(config: ResolvedConfig): void {
  const staged: unknown = config.publish?.staged
  const forms = 'publish.staged must be true, false or { tags: [\'latest\'], packages: [\'@scope/*\'] } (at least one of the two lists)'

  if (staged === undefined || typeof staged === 'boolean') {
    return
  }

  if (typeof staged !== 'object' || staged === null || Array.isArray(staged)) {
    throw new ConfigOptionError('publish.staged', forms)
  }

  const { tags, packages, ...rest } = staged as Record<string, unknown>
  const isList = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.length > 0)

  if (Object.keys(rest).length > 0 || (tags === undefined && packages === undefined) || (tags !== undefined && !isList(tags)) || (packages !== undefined && !isList(packages))) {
    throw new ConfigOptionError('publish.staged', forms)
  }
}

/** `publish.approve` is `'prompt'`, `true` or `false` */
function assertValidApprove(config: ResolvedConfig): void {
  const approve: unknown = config.publish?.approve
  if (approve !== undefined && approve !== 'prompt' && typeof approve !== 'boolean') {
    throw new ConfigOptionError('publish.approve', 'publish.approve must be \'prompt\', true or false')
  }
}

/**
 * `coAuthor` is `true`, `false` or `{ name, email }`: both on one line
 * and without `<>`, as they are written in a trailer of the commit
 */
function assertValidCoAuthor(config: Pick<ResolvedConfig, 'coAuthor'>): void {
  const coAuthor: unknown = config.coAuthor
  if (coAuthor === undefined || typeof coAuthor === 'boolean') {
    return
  }

  const { name, email } = (coAuthor ?? {}) as Record<string, unknown>
  const isName = typeof name === 'string' && name !== '' && name === name.trim() && !/[<>\r\n]/.test(name)
  const isEmail = typeof email === 'string' && /^[^\s@<>]+@[^\s@<>]+$/.test(email)
  if (!isName || !isEmail) {
    throw new ConfigOptionError('coAuthor', 'coAuthor must be true, false or { name: \'my-app[bot]\', email: \'bot@my-app.com\' }')
  }
}

/** `credit` is `true`, `false` or `{ name, url, logo }`, with http(s) URLs */
function assertValidCredit(config: Pick<ResolvedConfig, 'credit'>): void {
  const credit: unknown = config.credit
  if (credit === undefined || typeof credit === 'boolean') {
    return
  }

  const { name, url, logo } = (credit ?? {}) as Record<string, unknown>
  const isUrl = (value: unknown) => typeof value === 'string' && /^https?:\/\/\S+$/.test(value)
  if (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name) || !isUrl(url) || (logo !== undefined && !isUrl(logo))) {
    throw new ConfigOptionError('credit', 'credit must be true, false or { name: \'My app\', url: \'https://my-app.com\', logo: \'https://my-app.com/logo.svg\' } (logo is optional)')
  }
}

function setupLogger(logLevel?: LogLevel) {
  if (logLevel) {
    logger.setLevel(logLevel)
    logger.debug(`Log level set to: ${logLevel}`)
  }
}

async function resolveConfig(
  config: ResolvedConfig,
  cwd: string,
) {
  if (!config.repo) {
    // Undefined without a `repository` field nor an `origin` remote (a local repository)
    const resolvedRepoConfig = await resolveRepoConfig(cwd, { logger })

    if (resolvedRepoConfig) {
      config.repo = resolvedRepoConfig
    }
  }

  if (typeof config.repo === 'string') {
    config.repo = getRepoConfig(config.repo)
  }

  // When the user did not set a registry, resolve the effective one from their
  // npm config / .npmrc so a custom registry (e.g. a proxy) is respected. With
  // `registries`, only the declared registries are used: the .npmrc one is the
  // fallback of a package none of them covers (see resolveRegistryTargetsForPackage).
  if (config.publish && !config.publish.registry && !config.publish.registries?.length) {
    config.publish.registry = getNpmRegistry(cwd)
  }

  // A local run without GITHUB_TOKEN: the token of the GitHub CLI, when it is logged in
  if (config.tokens && !config.tokens.github && config.repo?.provider === 'github' && !isInCI()) {
    config.tokens.github = getGhCliToken(config.repo.domain)
    if (config.tokens.github) {
      logger.debug('GitHub token: the one of the GitHub CLI (gh auth token)')
    }
  }

  // A local run without GITLAB_TOKEN: the token of the GitLab CLI, when it is logged in
  if (config.tokens && !config.tokens.gitlab && config.repo?.provider === 'gitlab' && !isInCI()) {
    config.tokens.gitlab = getGlabCliToken(config.repo.domain)
    if (config.tokens.gitlab) {
      logger.debug('GitLab token: the one of the GitLab CLI (glab config get token)')
    }
  }

  return config
}

/**
 * Merge configs, the first one winning, as `defu` does, except that an array
 * replaces the array of the next configs instead of being concatenated with
 * it: `bump.dependencyTypes: ['peerDependencies']` is not completed with the
 * default `dependencies`, and a resolved config merged again is not duplicated.
 * An identity (`coAuthor`, `credit`) replaces the next one as a whole too: the
 * name of one is never given the email or the logo of another.
 */
const replaceWholeValues = createDefu((object, key, value, namespace) => {
  const isIdentity = namespace === '' && (key === 'coAuthor' || key === 'credit')
  if (Array.isArray(value) || (isIdentity && isPlainObject(value))) {
    (object as Record<PropertyKey, unknown>)[key] = value
    return true
  }
})

export function mergeConfig<T>(...configs: Array<T | null | undefined>): T {
  return replaceWholeValues({}, ...configs.filter(config => config != null) as Record<PropertyKey, unknown>[]) as T
}

/**
 * Merge user types with defaults: each user-defined entry replaces the default entirely.
 * This prevents defu's deep merge from adding default sub-properties
 * the user intentionally omitted (e.g. `docs: { title: '...' }` without `semver`).
 */
function mergeTypes<T extends Record<string, unknown>>(
  userTypes: T | undefined,
  defaultTypes: T,
): T {
  if (!userTypes) {
    return { ...defaultTypes }
  }

  return {
    ...defaultTypes,
    ...userTypes,
  }
}

/**
 * Options of the config file, each one optional (a mapped type, not
 * `DeepPartial<RelizyConfig>`, so that the API docs keep its name)
 */
export type RelizyConfigOverrides = { [Key in keyof RelizyConfig]?: DeepPartial<RelizyConfig[Key]> }

export interface LoadRelizyConfigOptions {
  /** Config already resolved (by `loadRelizyConfig()`), merged under the overrides without loading the config file again */
  baseConfig?: ResolvedRelizyConfig
  /** Options applied over the config file */
  overrides?: RelizyConfigOverrides
  /**
   * Name of the config, as `--config`: `relizy.standalone` loads `relizy.standalone.config.ts`.
   * A path loads that file: absolute, or relative to the project (`cwd`) with its extension
   * (`/configs/relizy.config.ts`, `./release/relizy.config.mjs`); the project stays `cwd`.
   * @default 'relizy'
   */
  configFile?: string
  /**
   * Profile of `profiles` to apply: its options come over the config file and
   * under the `overrides`. A `baseConfig` resolved with another profile throws a
   * `ProfileConflictError`: load the config again with the new profile.
   */
  profile?: string
}

/**
 * A copy of the plain objects of a config (the arrays, the functions and the
 * other values are kept as is), so that a command changing its config does
 * not change the config it was given
 */
function copyPlainObjects<T>(value: T): T {
  if (!isPlainObject(value)) {
    return value
  }

  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    copyPlainObjects(entry),
  ])) as T
}

/** The top-level options the config files set, before the defaults: by resolved config */
const userConfigKeys = new WeakMap<ResolvedRelizyConfig, Set<string>>()

/**
 * True when a config file sets the top-level option `key` (`commitlint`), the
 * defaults left out: every option has a value once the config is resolved
 */
export function isSetInUserConfig(config: ResolvedRelizyConfig, key: keyof RelizyConfig): boolean {
  return userConfigKeys.get(config)?.has(key) ?? false
}

/**
 * A base config is already resolved: the overrides are applied to it without
 * loading the config file and the `.env` file again (a command run by
 * `release` gets its config). A config derived for a version group (see
 * `resolveVersionGroups`) stays one, a reload would bring `monorepo.groups`
 * back into it.
 */
function applyOverridesToBaseConfig(baseConfig: ResolvedRelizyConfig, overrides?: RelizyConfigOverrides, profile?: string): ResolvedRelizyConfig {
  // The options of the profile of the base config cannot be taken out: a config never mixes two profiles
  if (profile && baseConfig.profile && profile !== baseConfig.profile) {
    throw new ProfileConflictError(profile, baseConfig.profile)
  }
  const profileOptions = profile && profile !== baseConfig.profile
    ? getProfileOptions(getProfile(baseConfig, profile))
    : undefined
  const config = mergeConfig(overrides, profileOptions, copyPlainObjects(baseConfig)) as ResolvedRelizyConfig
  // An application gives its identity with the overrides, often over a config already resolved
  assertValidCoAuthor(config)
  assertValidCredit(config)
  validateReleaseNotes(config)
  // The hooks of the overrides come after the ones of the config, they do not replace them
  if (overrides?.hooks) {
    config.hooks = chainHooks(baseConfig.hooks, overrides.hooks as HookConfig)
  }
  if (profileOptions) {
    config.profile = profile
  }
  setupLogger(overrides?.logLevel || config.logLevel)
  const userKeys = userConfigKeys.get(baseConfig)
  if (userKeys) {
    userConfigKeys.set(config, new Set([
      ...userKeys,
      ...Object.keys(profileOptions ?? {}),
    ]))
  }

  const groupName = getVersionGroupName(baseConfig)

  return groupName
    ? markVersionGroupConfig(config, groupName)
    : config
}

/** The top-level keys of the overrides that have a value */
function getDefinedKeys(overrides?: RelizyConfigOverrides): string[] {
  return Object.entries(overrides ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
}

/**
 * Merge the profile asked (`options.profile`) and the overrides over the config
 * file: defaults < config file < profile < overrides. The hooks of the
 * overrides come after the ones of the file. Returns the options set by the profile and the overrides.
 */
function applyProfileAndOverrides(results: { config: ResolvedConfig }, options?: LoadRelizyConfigOptions): string[] {
  const fileHooks = results.config.hooks
  const profileOptions = options?.profile
    ? getProfileOptions(getProfile(results.config, options.profile))
    : undefined
  const keys = Object.keys(profileOptions ?? {})

  if (options?.profile) {
    logger.debug(`Profile "${options.profile}": ${keys.join(', ') || 'no option'}`)
  }

  results.config = mergeConfig(options?.overrides, profileOptions, results.config) as ResolvedConfig

  if (options?.profile) {
    results.config.profile = options.profile
  }

  if (options?.overrides?.hooks) {
    results.config.hooks = chainHooks(fileHooks, options.overrides.hooks as HookConfig)
  }

  // What the overrides set counts as set by the user, as when the config loader merges them
  return [
    ...keys,
    ...getDefinedKeys(options?.overrides),
  ]
}

const CONFIG_FILE_EXTENSIONS = new Set([
  '.ts',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
])

/**
 * A config given by path: absolute, relative to the project (`./configs/relizy.config.ts`),
 * or a file name with its extension. A name (`relizy.standalone`) is not one.
 */
export function isConfigFilePath(configFile: string): boolean {
  return isAbsolute(configFile)
    || /[/\\]/.test(configFile)
    || CONFIG_FILE_EXTENSIONS.has(extname(configFile))
}

/**
 * A config importing `relizy` (`import { defineConfig } from 'relizy'`) gets the
 * running relizy, not the one of the project: it loads even when the project
 * does not have relizy in its `node_modules` (relizy installed elsewhere, run by
 * an application). Only `relizy` and the subpaths it exports (`relizy/cli`) are
 * rewritten; without the running relizy (bundled in another program), the
 * config gets the relizy of the project.
 */
export function getConfigJitiOptions(from?: string): { alias?: Record<string, string> } {
  const aliases = getOwnImportAliases(from)

  return Object.keys(aliases).length > 0
    ? { alias: aliases }
    : {}
}

/** The options of the config loader selecting the config file: a name, or the path of the file (the project stays `cwd`) */
function getConfigFileOptions(configFile: string | undefined, cwd: string): { name: string, configFile?: string } {
  if (configFile && isConfigFilePath(configFile)) {
    return {
      name: 'relizy',
      configFile: resolve(cwd, configFile),
    }
  }

  return { name: configFile ?? 'relizy' }
}

/** A config asked by name or path that does not exist is an error, the default config may be missing */
function assertConfigFileFound(found: unknown, configFile: string | undefined, cwd: string): void {
  if (typeof found === 'string') {
    return
  }

  const missing = configFile && isConfigFilePath(configFile)
    ? `No config file found at "${resolve(cwd, configFile)}"`
    : `No config file found with name "${configFile ?? 'relizy'}"`

  logger.debug(missing)

  if (configFile) {
    logger.error(missing)
    throw new Error(missing)
  }
}

export async function loadRelizyConfig(options?: LoadRelizyConfigOptions): Promise<ResolvedRelizyConfig> {
  if (options?.baseConfig) {
    return applyOverridesToBaseConfig(options.baseConfig, options.overrides, options.profile)
  }

  const cwd = options?.overrides?.cwd ?? process.cwd()

  await setupDotenv({ cwd })

  const defaultConfig = getDefaultConfig(cwd)

  // Extract types from defaults to handle them separately
  const { types: defaultTypes, ...defaultsWithoutTypes } = defaultConfig

  const hasOverlay = Boolean(options?.profile || options?.overrides?.hooks)

  const results = await loadConfig<ResolvedConfig>({
    dotenv: true,
    cwd,
    ...getConfigFileOptions(options?.configFile, cwd),
    packageJson: true,
    defaults: defaultsWithoutTypes as ResolvedConfig,
    // With a profile or hooks, the overrides are merged after them (below): defaults < config file < profile < overrides
    overrides: (hasOverlay
      ? {}
      : mergeConfig(options?.overrides)) as ResolvedConfig,
    merger: mergeConfig,
    jitiOptions: getConfigJitiOptions(),
  })

  validateProfiles(results.config)

  const profileKeys = hasOverlay
    ? applyProfileAndOverrides(results, options)
    : []

  // Merge types: user entries replace defaults entirely (no deep merge)
  results.config.types = mergeTypes(
    results.config.types,
    defaultTypes,
  )

  assertConfigFileFound(results._configFile, options?.configFile, cwd)

  setupLogger(options?.overrides?.logLevel || results.config.logLevel)

  assertNoRemovedOptions(results.config)
  assertValidTagBody(results.config)
  assertValidSyncRules(results.config)
  assertValidStaged(results.config)
  assertValidApprove(results.config)
  assertValidCoAuthor(results.config)
  assertValidCredit(results.config)
  validateVersionGroups(results.config as ResolvedRelizyConfig)
  validateReleaseNotes(results.config as ResolvedRelizyConfig)

  logger.verbose('User config:', formatJson(results.config.changelog))

  resolveTemplateDefaults(results.config)

  const resolvedConfig = await resolveConfig(results.config, cwd)

  logger.debug('Resolved config:', formatJson(redactSecrets(resolvedConfig)))

  userConfigKeys.set(resolvedConfig as ResolvedRelizyConfig, new Set([
    ...(results.layers ?? []).flatMap(layer => Object.keys(layer.config ?? {})),
    // With a profile or hooks, the overrides are merged by `applyProfileAndOverrides`, not by c12: they are not in its layers
    ...profileKeys,
  ]))

  return resolvedConfig as ResolvedRelizyConfig
}

export type ResolvedConfig = RelizyConfig & ReturnType<typeof getDefaultConfig> & {
  /** Name of the profile applied (`--profile`, `profile` option), none without one */
  profile?: string
}
export type ResolvedRelizyConfig = ResolvedConfig & {
  output: string
}

export function defineConfig(config: RelizyConfig) {
  return config
}
