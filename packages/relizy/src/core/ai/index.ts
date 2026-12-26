import type { GitCommit } from '@relizy/core'
import type { AIPromptTarget } from '../../types'
import type { ResolvedRelizyConfig } from '../config'
import type { AIChangelogLines, AIChanges } from './changes'
import type { AIEntryText } from './entries'
import type { AIReleaseContext } from './prompts'
import type { AIGenerateRequest } from './provider'
import { Buffer } from 'node:buffer'
import { logger } from '@maz-ui/node'
import { upperFirst } from '@maz-ui/utils/helpers/upperFirst'
import { formatDuration, isPrerelease, plural } from '@relizy/core'
import { readChangelogSection } from '../changelog-section'
import { getEventContext, getRunState } from '../events'
import { hasVersionGroups, resolveVersionGroups } from '../groups'
import { describeAIUsage, isAIPreviewEnabled, recordAIRewrite, reportDetail, reportProgress, reportStepNote } from '../progress'
import { getSocialChangelog } from '../social'
import { isPrereleaseOnlyRelease } from '../version'
import { isChangelogSelected, selectsAnyChangelog } from './changelog-selection'
import { describeAIChanges, getChangelogChanges } from './changes'
import { buildEntriesPrompt, getEntryKey, getEntryPackages, getListedLines, parseEntries, renderEntries } from './entries'
import { BASE_PROMPT, CHANGES_PROMPT, ENTRIES_PROMPT, MAX_LENGTH_PROMPT, PROVIDER_RELEASE_PROMPT, RELEASE_NOTES_PROMPT, RELEASES_PROMPT, SLACK_FORMAT_PROMPTS, SLACK_PROMPT, TEAMS_PROMPT, TWITTER_PROMPT, TWITTER_RELEASES_PROMPT } from './prompts'
import { getAIProvider } from './registry'

export { isChangelogSelected, warnUnknownChangelogPackages } from './changelog-selection'
export type { AIChangelogLines } from './changes'
export type { AIReleaseContext } from './prompts'

const PLATFORM_PROMPTS: Record<AIPromptTarget, string> = {
  // The changelog files and the release notes share their text
  changelog: PROVIDER_RELEASE_PROMPT,
  providerRelease: PROVIDER_RELEASE_PROMPT,
  // Written change by change, see `release-notes.ts`
  releaseNotes: RELEASE_NOTES_PROMPT,
  twitter: TWITTER_PROMPT,
  slack: SLACK_PROMPT,
  teams: TEAMS_PROMPT,
}

const PLATFORM_NAMES = { twitter: 'Twitter', slack: 'Slack', teams: 'Teams' } as const

export type AISocialPlatform = keyof typeof PLATFORM_NAMES

function substitutePlaceholders(prompt: string, vars: Record<string, string | undefined>): string {
  let result = prompt
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined) {
      result = result.replaceAll(`{{${key}}}`, value)
    }
  }
  return result
}

/**
 * Extra guidelines of a target: a string applies to every target, an object
 * adds its `global` guidelines followed by the target-specific ones.
 */
function getExtraGuidelines(config: ResolvedRelizyConfig, target: AIPromptTarget): string[] {
  const guidelines = config.ai?.extraGuidelines
  if (!guidelines) {
    return []
  }
  if (typeof guidelines === 'string') {
    return [guidelines]
  }
  return [guidelines.global, guidelines[target]].filter((guideline): guideline is string => !!guideline?.trim())
}

export function assemblePrompt(
  config: ResolvedRelizyConfig,
  target: AIPromptTarget,
  maxLength?: number,
  builtIn?: string[],
): string {
  const vars = {
    language: config.ai.language,
    maxLength: maxLength?.toString(),
  }

  const override = config.ai?.systemPromptOverrides?.[target]
  if (override) {
    return substitutePlaceholders(override, vars)
  }

  const parts = builtIn ?? [BASE_PROMPT, PLATFORM_PROMPTS[target]]
  if (target === 'slack') {
    parts.push(SLACK_FORMAT_PROMPTS[getSocialChangelog(config.social?.slack?.changelog, 'summary') === 'full'
      ? 'full'
      : 'summary'])
  }
  // Relizy keeps the highlights of a tweet that fit
  if (maxLength !== undefined && target !== 'twitter') {
    parts.push(MAX_LENGTH_PROMPT)
  }
  parts.push(...getExtraGuidelines(config, target))

  return substitutePlaceholders(parts.join('\n\n'), vars)
}

/**
 * Apply `--ai` / `--no-ai` to the AI targets. The CHANGELOG.md files are opt-in:
 * `--ai` only turns them on for `relizy changelog` (`changelog: true`), and the
 * release notes for `relizy release-notes` (`releaseNotes: true`).
 */
export function applyAIOverride(config: ResolvedRelizyConfig, ai?: boolean, { changelog = false, releaseNotes = false }: { changelog?: boolean, releaseNotes?: boolean } = {}): void {
  if (ai === undefined)
    return

  if (!config.ai) {
    config.ai = {} as ResolvedRelizyConfig['ai']
  }
  const aiConfig = config.ai as NonNullable<ResolvedRelizyConfig['ai']>
  // `--ai` and `--no-ai` switch the targets, their `onlyStable` stays
  if (changelog || !ai) {
    aiConfig.changelog = { ...aiConfig.changelog, enabled: ai }
  }
  if (releaseNotes || !ai) {
    aiConfig.releaseNotes = { ...aiConfig.releaseNotes, enabled: ai }
  }
  aiConfig.providerRelease = { ...aiConfig.providerRelease, enabled: ai }
  aiConfig.social = {
    twitter: { ...aiConfig.social?.twitter, enabled: ai },
    slack: { ...aiConfig.social?.slack, enabled: ai },
    teams: { ...aiConfig.social?.teams, enabled: ai },
  }
}

/**
 * True when the AI rewrites this version for the target: with `onlyStable`
 * (of the target, else `ai.onlyStable`), a prerelease keeps its raw changelog
 */
export function isAIRewritingVersion(config: ResolvedRelizyConfig, target: AIPromptTarget, version: string | undefined): boolean {
  return !isAIOnlyStable(config, target) || !isPrerelease(version)
}

/**
 * True when the AI of the target can run in the release: false when every
 * version is a prerelease (see `isPrereleaseOnlyRelease`) with `onlyStable`,
 * where they keep their raw changelog. The safety checks skip its provider then.
 */
export function isAIRunInRelease(config: ResolvedRelizyConfig, target: AIPromptTarget, versions?: string[]): boolean {
  return !isAIOnlyStable(config, target) || !isPrereleaseOnlyRelease(config, versions)
}

function isAIOnlyStable(config: ResolvedRelizyConfig, target: AIPromptTarget): boolean {
  const targetConfig = target === 'providerRelease' || target === 'changelog' || target === 'releaseNotes'
    ? config.ai?.[target]
    : config.ai?.social?.[target]

  return targetConfig?.onlyStable ?? config.ai?.onlyStable ?? true
}

export function isAIProviderReleaseEnabled(config: ResolvedRelizyConfig): boolean {
  return !!config.ai?.providerRelease?.enabled
}

export function isAIChangelogEnabled(config: ResolvedRelizyConfig): boolean {
  return !!config.ai?.changelog?.enabled
}

export function isAISocialEnabled(config: ResolvedRelizyConfig, platform: AISocialPlatform): boolean {
  // The AI writes the changelog of a Teams card with `changelog: 'summary'`, of a Slack message unless `changelog: 'none'`
  if (platform === 'teams' && getSocialChangelog(config.social?.teams?.changelog, 'none') !== 'summary') {
    return false
  }
  if (platform === 'slack' && getSocialChangelog(config.social?.slack?.changelog, 'summary') === 'none') {
    return false
  }

  return !!config.social?.[platform]?.enabled && !!config.ai?.social?.[platform]?.enabled
}

/**
 * True when the AI rewrites a changelog of the run: the `ai` option of the run
 * wins over `enabled`, then the `ai.changelog` options of the config and of the
 * version groups. Never when every version is a prerelease with `onlyStable`,
 * nor when `root` and `packages` select no changelog of the project.
 */
export function usesAIChangelog({ config, ai, versions, groups: only }: {
  config: ResolvedRelizyConfig
  ai?: boolean
  versions?: string[]
  groups?: string[]
}): boolean {
  const canBeOn = ai ?? (isAIChangelogEnabled(config) || config.monorepo?.groups?.some(group => group.ai?.changelog?.enabled))
  if (!canBeOn) {
    return false
  }

  const configs = hasVersionGroups(config)
    ? resolveVersionGroups({ config, only }).map(group => group.config)
    : [config]

  return configs.some(target => (ai || isAIChangelogEnabled(target))
    && isAIRunInRelease(target, 'changelog', versions)
    && selectsAnyChangelog(target))
}

export async function aiSafetyCheck({ config }: { config: ResolvedRelizyConfig }): Promise<void> {
  const provider = getAIProvider(config)
  await provider.safetyCheck(config)
}

/**
 * The AI is not called in dry-run (each call costs): the raw text is kept
 * and the output tells that the rewrite is simulated
 */
export function simulateRewrite({ subject, provider, changes }: { subject: string, provider: string, changes?: AIChanges }): void {
  const details = changes
    ? `, ${describeAIChanges(changes)}`
    : ''
  logger.info(`✨ AI rewrite of ${subject} simulated (dry run, --ai-preview to call the AI): the raw text is kept`)
  reportStepNote(`${upperFirst(subject)}: AI rewrite simulated (${provider} not called in dry run, see --ai-preview${details})`, { ai: true })
  recordAIRewrite({ subject, provider, simulated: true })
}

/**
 * Call the provider, and record the rewrite with its duration, tokens and cost
 */
export async function rewrite({ subject, config, changes, request }: {
  subject: string
  config: ResolvedRelizyConfig
  changes?: AIChanges
  request: AIGenerateRequest
}): Promise<string> {
  const provider = getAIProvider(config)
  const started = Date.now()
  logger.info(`✨ Rewriting ${subject} with AI (${provider.name})`)
  reportProgress(`Rewriting ${subject} with AI (${provider.name})`, { ai: true })

  const { text, usage = {} } = await provider.generate(config, changes && !request.isComplete
    ? { ...request, systemPrompt: `${request.systemPrompt}\n\n${CHANGES_PROMPT}`, changes: changes.text }
    : request)

  const durationMs = Date.now() - started
  const details = [
    formatDuration(durationMs),
    ...describeAIUsage(usage),
    ...(changes
      ? [
          describeAIChanges(changes),
        ]
      : []),
  ].join(', ')
  logger.info(`✨ ${upperFirst(subject)} rewritten by AI in ${details}`)
  reportStepNote(`${upperFirst(subject)} rewritten by AI (${provider.name}) in ${details}`, { ai: true })
  recordAIRewrite({
    subject,
    provider: provider.name,
    simulated: false,
    durationMs,
    ...usage,
  })

  return text
}

const RELEASE_BODIES = Symbol('AI release bodies')

/** The changelogs the AI rewrote in this run, so the changelog files and the release notes share their text */
function getRewrittenBodies(): Map<string, string> {
  return getRunState(RELEASE_BODIES, () => new Map())
}

/** The rewrite of a text in this run: shared by the steps of a command, never between two of them */
function getSharedRewrite(parts: (string | undefined)[], context?: AIReleaseContext): { get: () => string | undefined, set: (text: string) => void } | undefined {
  if (!context?.version || !getEventContext()) {
    return undefined
  }
  const key = JSON.stringify(parts)

  return {
    get: () => getRewrittenBodies().get(key),
    set: (text) => {
      getRewrittenBodies().set(key, text)
    },
  }
}

/** What explains the changelogs of a call to the model */
async function readAIChanges({ config, changelogs, prompt }: { config: ResolvedRelizyConfig, changelogs: AIChangelogLines[], prompt: string }): Promise<AIChanges | undefined> {
  return await getChangelogChanges({
    config,
    changelogs,
    maxPromptSize: getAIProvider(config).maxPromptSize,
    promptSize: Buffer.byteLength(prompt),
  })
}

interface AIReleaseBodyOptions {
  config: ResolvedRelizyConfig
  rawBody: string
  /**
   * The lines of the changelog, for their code and descriptions (`ai.includeDiff`, `ai.includePrDescription`)
   */
  changelog?: AIChangelogLines
  context?: AIReleaseContext
  dryRun?: boolean
  /**
   * The tag of the release, to find its entry in the `CHANGELOG.md`
   */
  tag?: string
}

/** The words of a text: a formatter can change its spaces, its bullets and its escapes */
function normalizeText(text: string): string {
  return text.replaceAll(/[\s*_\\-]+/g, '')
}

/**
 * The text the AI wrote in the `CHANGELOG.md` of the release, when the notes are
 * written with the same prompts: `provider-release` alone, after the release,
 * gives the same text. Undefined when the entry is missing, or is the raw one.
 */
function getChangelogFileBody({ config, rawBody, changelog, context, tag }: AIReleaseBodyOptions): string | undefined {
  const isSamePrompt = assemblePrompt(config, 'changelog', undefined, [ENTRIES_PROMPT]) === assemblePrompt(config, 'providerRelease', undefined, [ENTRIES_PROMPT])

  if (
    !tag
    || !changelog
    || !isSamePrompt
    || !isAIChangelogEnabled(config)
    || !isChangelogSelected(config, changelog.packagePath === config.cwd
      ? { isRoot: true }
      : { isRoot: false, packageName: context?.project ?? '' })
    || !isAIRewritingVersion(config, 'changelog', context?.version)
    // What the hook changes is for the file only
    || config.hooks?.['generate:changelog']
  ) {
    return undefined
  }

  const body = readChangelogSection({ directory: changelog.packagePath, tag, config })

  // The raw text of a failed rewrite: the AI tries again
  return body && normalizeText(body) !== normalizeText(rawBody)
    ? body
    : undefined
}

/** The notes of a release already written in its `CHANGELOG.md` */
function reuseChangelogFile(options: AIReleaseBodyOptions & { target: 'changelog' | 'providerRelease', subject: string }): string | undefined {
  const body = options.target === 'providerRelease'
    ? getChangelogFileBody(options)
    : undefined

  if (body) {
    logger.info(`✨ The text of the CHANGELOG.md is reused for ${options.subject}`)
    reportStepNote(`${upperFirst(options.subject)}: text of the CHANGELOG.md reused, no AI call`, { ai: true })
    shareWithSocial({ context: options.context, rawBody: options.rawBody, body })
  }

  return body
}

/**
 * Rewrite the changes of a release. The same changes of the same version, with
 * the same prompt, are rewritten once per run.
 */
function generateAIReleaseBody(options: AIReleaseBodyOptions & {
  target: 'changelog' | 'providerRelease'
  subject: string
}): Promise<string> {
  const { config, target, rawBody, changelog } = options

  if (!rawBody.trim()) {
    logger.debug('AI skipped: empty changelog body')
    return Promise.resolve(rawBody)
  }

  const lines = changelog
    ? getListedLines(changelog, config)
    : []

  // A prompt of the project rewrites the changelog as a whole, as documented
  return changelog && lines.length > 0 && !config.ai?.systemPromptOverrides?.[target]
    ? generateEntries({
        ...options,
        changelog: { ...changelog, lines },
      })
    : generateWholeBody(options)
}

function reportReuse(subject: string): void {
  logger.info(`✨ The AI rewrite of the same changes is reused for ${subject}`)
  reportStepNote(`${upperFirst(subject)}: AI rewrite of the same changes reused, no AI call`, { ai: true })
}

const ENTRIES = Symbol('AI entries')

/**
 * The texts of the changes written in this run, by what identifies them: the
 * changelog of a package and the root one tell the same
 */
function getWrittenEntries(): Map<string, AIEntryText> {
  return getEventContext()
    ? getRunState(ENTRIES, () => new Map<string, AIEntryText>())
    : new Map<string, AIEntryText>()
}

/** The changes rewritten one by one, the ones already written left out */
async function generateEntries(options: AIReleaseBodyOptions & {
  target: 'changelog' | 'providerRelease'
  subject: string
  changelog: AIChangelogLines
}): Promise<string> {
  const { config, target, rawBody, changelog, subject, context, dryRun = false } = options
  const provider = getAIProvider(config)
  const systemPrompt = assemblePrompt(config, target, undefined, [ENTRIES_PROMPT])
  const written = getWrittenEntries()
  const packages = getEntryPackages(config)
  const getKey = (line: GitCommit) => JSON.stringify([
    systemPrompt,
    context?.version,
    // A change of several packages is told by each changelog
    getEntryKey(line, packages) ?? [changelog.packagePath, line.hash ?? line.shortHash, line.description],
  ])
  const texts = new Map<GitCommit, AIEntryText>()
  for (const line of changelog.lines) {
    const text = written.get(getKey(line))
    if (text) {
      texts.set(line, text)
    }
  }
  const render = () => {
    const body = renderEntries({ lines: changelog.lines, texts, config })
    shareWithSocial({ context, rawBody, body })
    return body
  }

  const lines = changelog.lines.filter(line => !texts.has(line))
  if (lines.length === 0) {
    reportReuse(subject)
    return [
      ...texts.values(),
    ].some(text => text.simulated)
      ? rawBody
      : render()
  }

  const fileBody = reuseChangelogFile(options)
  if (fileBody) {
    return fileBody
  }

  const { prompt, changes } = await buildEntriesPrompt({
    config,
    lines,
    packagePath: changelog.packagePath,
    context,
    maxPromptSize: provider.maxPromptSize,
  })
  reportAIInput({ subject, systemPrompt, prompt })

  if (dryRun && !isAIPreviewEnabled()) {
    simulateRewrite({ subject, provider: provider.name, changes })
    for (const line of lines) {
      written.set(getKey(line), { summary: line.description, points: [], simulated: true })
    }
    return rawBody
  }

  try {
    const output = await rewrite({
      subject,
      config,
      changes,
      request: { systemPrompt, prompt, isComplete: true },
    })
    reportDetail(`AI output of ${subject}`, output)

    const parsed = parseEntries({
      output,
      prompt,
      lines,
      config,
      canOmit: getExtraGuidelines(config, target).length > 0,
    })
    if (parsed.size === 0) {
      throw new Error('the model wrote none of the changes')
    }
    if (parsed.size < lines.length) {
      logger.warn(`The AI wrote no usable text for ${plural(lines.length - parsed.size, 'change')} of ${subject}: the raw text is used`)
    }
    const omitted = [
      ...parsed.values(),
    ].filter(text => text.omitted).length
    if (omitted > 0) {
      logger.info(`The AI wrote nothing for ${plural(omitted, 'change')} of ${subject}, as asked: left out`)
    }
    for (const [line, text] of parsed) {
      texts.set(line, text)
      written.set(getKey(line), text)
    }

    return render()
  }
  catch (error) {
    return handleFallback(config, rawBody, error)
  }
}

/** The changelog rewritten as a whole, with a prompt of the project */
async function generateWholeBody(options: AIReleaseBodyOptions & {
  target: 'changelog' | 'providerRelease'
  subject: string
}): Promise<string> {
  const { config, target, rawBody, changelog, subject, context, dryRun = false } = options
  const provider = getAIProvider(config)
  const systemPrompt = assemblePrompt(config, target)
  const shared = getSharedRewrite([
    provider.name,
    systemPrompt,
    context?.project,
    context?.version,
    rawBody,
  ], context)
  const rewritten = shared?.get()

  if (rewritten !== undefined) {
    reportReuse(subject)
    return rewritten
  }

  const fileBody = reuseChangelogFile(options)
  if (fileBody) {
    return fileBody
  }

  const changes = await readAIChanges({
    config,
    changelogs: changelog
      ? [changelog]
      : [],
    prompt: rawBody,
  })
  reportAIInput({
    subject,
    systemPrompt,
    prompt: rawBody,
    changes,
  })

  if (dryRun && !isAIPreviewEnabled()) {
    simulateRewrite({ subject, provider: provider.name, changes })
    shared?.set(rawBody)
    return rawBody
  }

  try {
    const body = await rewrite({
      subject,
      config,
      changes,
      request: { systemPrompt, prompt: rawBody, context },
    })
    reportDetail(`AI output of ${subject}`, body)
    shareWithSocial({ context, rawBody, body })
    shared?.set(body)

    return body
  }
  catch (error) {
    return handleFallback(config, rawBody, error)
  }
}

/** What the model receives, with `--log-level verbose` and in the log file */
export function reportAIInput({ subject, systemPrompt, prompt, changes }: { subject: string, systemPrompt: string, prompt: string, changes?: AIChanges }): void {
  reportDetail(`AI system prompt of ${subject}`, systemPrompt)
  if (changes) {
    reportDetail(`AI input of ${subject}, what explains the changes`, changes.text)
  }
  reportDetail(`AI input of ${subject}`, prompt)
}

const SOCIAL_BODIES = Symbol('AI bodies of the social posts')

function getSocialKey(version: string, rawBody: string): string {
  return JSON.stringify([
    version,
    rawBody.trim(),
  ])
}

/** The posts start from the text of the release: clearer and shorter than the code of the changes */
function shareWithSocial({ context, rawBody, body }: { context?: AIReleaseContext, rawBody: string, body: string }): void {
  // Every change left out: the post rewrites the raw changelog, its own guidelines decide
  if (context?.version && getEventContext() && body.trim()) {
    getRunState(SOCIAL_BODIES, () => new Map<string, string>()).set(getSocialKey(context.version, rawBody), body)
  }
}

function getSharedBody(version: string | undefined, rawBody: string): string | undefined {
  return version && getEventContext()
    ? getRunState(SOCIAL_BODIES, () => new Map<string, string>()).get(getSocialKey(version, rawBody))
    : undefined
}

export function generateAIProviderReleaseBody({ label, ...options }: AIReleaseBodyOptions & {
  /**
   * The release, for the output: `v2.0.0`
   */
  label?: string
}): Promise<string> {
  return generateAIReleaseBody({
    ...options,
    target: 'providerRelease',
    subject: label
      ? `the notes of ${label}`
      : 'the release notes',
  })
}

export function generateAIChangelogBody({ packageName, isRoot = false, ...options }: AIReleaseBodyOptions & {
  packageName: string
  /** The changelog of the root of a monorepo */
  isRoot?: boolean
}): Promise<string> {
  return generateAIReleaseBody({
    ...options,
    target: 'changelog',
    subject: isRoot
      ? 'the root changelog'
      : `the changelog of ${packageName}`,
  })
}

export async function generateAISocialChangelog({ config, rawBody, changelog, fallbackBody, platform, maxLength, context, dryRun = false }: {
  config: ResolvedRelizyConfig
  dryRun?: boolean
  /** Input sent to the AI. Typically the rich (non-minified) changelog so the model has context. */
  rawBody: string
  /** The lines of the changelog, for their code and descriptions */
  changelog?: AIChangelogLines
  /** Value returned when the AI fails and fallback is 'raw'. Defaults to rawBody. */
  fallbackBody?: string
  platform: AISocialPlatform
  maxLength?: number
  context?: AIReleaseContext
}): Promise<string> {
  const fallbackValue = fallbackBody ?? rawBody

  if (!rawBody.trim()) {
    logger.debug(`AI skipped for ${platform}: empty changelog body`)
    return fallbackValue
  }

  const provider = getAIProvider(config)
  const subject = `the ${PLATFORM_NAMES[platform]} post`

  const systemPrompt = assemblePrompt(config, platform, maxLength)
  const sharedBody = getSharedBody(context?.version, rawBody)
  const prompt = sharedBody ?? rawBody
  const changes = await readAIChanges({
    config,
    changelogs: changelog && !sharedBody
      ? [changelog]
      : [],
    prompt,
  })

  reportAIInput({
    subject,
    systemPrompt,
    prompt,
    changes,
  })

  if (dryRun && !isAIPreviewEnabled()) {
    simulateRewrite({ subject, provider: provider.name, changes })
    return fallbackValue
  }

  try {
    const output = await rewrite({
      subject,
      config,
      changes,
      request: { systemPrompt, prompt, context },
    })
    reportDetail(`AI output of ${subject}`, output)
    return output
  }
  catch (error) {
    return handleFallback(config, fallbackValue, error)
  }
}

/**
 * A version of a post announcing several versions
 */
export interface AISocialRelease {
  id: string
  version?: string
  /**
   * `<name> <version>`
   */
  title: string
  /**
   * Changelog of the version (markdown)
   */
  body: string
  /**
   * Its lines, for their code and descriptions
   */
  changelog?: AIChangelogLines
  /**
   * Maximum number of highlights (Twitter)
   */
  highlights?: number
}

const RELEASE_OUTPUT_REGEX = /<release\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/release>/g

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

/**
 * Rewrite the changelogs of the versions of a post in a single AI call. Returns
 * the rewritten changelog of each version found in the output, by id: the
 * missing ones (or all of them when the call fails and `ai.fallback` is `raw`)
 * keep their raw changelog.
 */
export async function generateAISocialReleases({ config, releases, platform, maxLength, dryRun = false }: {
  config: ResolvedRelizyConfig
  dryRun?: boolean
  releases: AISocialRelease[]
  platform: AISocialPlatform
  maxLength?: number
}): Promise<Map<string, string>> {
  const input = releases.filter(release => release.body.trim()).map((release) => {
    const sharedBody = getSharedBody(release.version, release.body)

    return sharedBody
      ? { ...release, body: sharedBody, changelog: undefined }
      : release
  })

  if (input.length === 0) {
    logger.debug(`AI skipped for ${platform}: empty changelogs`)
    return new Map()
  }

  const provider = getAIProvider(config)
  const subject = `the ${PLATFORM_NAMES[platform]} post of ${plural(input.length, 'version')}`

  const releasesPrompt = platform === 'twitter'
    ? `${RELEASES_PROMPT}\n${TWITTER_RELEASES_PROMPT}`
    : RELEASES_PROMPT
  const systemPrompt = `${assemblePrompt(config, platform, maxLength)}\n\n${releasesPrompt}`
  const prompt = input
    .map((release) => {
      const highlights = release.highlights
        ? ` highlights="${release.highlights}"`
        : ''
      return `<release id="${escapeAttribute(release.id)}" title="${escapeAttribute(release.title)}"${highlights}>\n${release.body}\n</release>`
    })
    .join('\n\n')

  const changes = await readAIChanges({
    config,
    changelogs: input.flatMap(release => release.changelog ?? []),
    prompt,
  })

  reportAIInput({
    subject,
    systemPrompt,
    prompt,
    changes,
  })

  if (dryRun && !isAIPreviewEnabled()) {
    simulateRewrite({ subject, provider: provider.name, changes })
    return new Map()
  }

  try {
    const output = await rewrite({
      subject,
      config,
      changes,
      request: { systemPrompt, prompt },
    })
    const rewritten = new Map([
      ...output.matchAll(RELEASE_OUTPUT_REGEX),
    ].map(([, id, body]) => [
      id!,
      body!.trim(),
    ]))
    const missing = input.filter(release => !rewritten.get(release.id))

    reportDetail(`AI output of ${subject}`, output)

    if (missing.length > 0) {
      logger.warn(`AI output has no changelog for ${missing.map(release => release.title).join(', ')}: their raw changelog is used`)
    }

    return rewritten
  }
  catch (error) {
    handleFallback(config, '', error)
    return new Map()
  }
}

function handleFallback(config: ResolvedRelizyConfig, rawBody: string, error: unknown): string {
  const fallback = config.ai?.fallback ?? 'raw'
  const message = error instanceof Error
    ? error.message
    : String(error)

  if (fallback === 'fail') {
    throw new Error(`AI generation failed: ${message}`, { cause: error })
  }

  logger.warn(`AI generation failed, falling back to raw body: ${message}`)
  return rawBody
}
