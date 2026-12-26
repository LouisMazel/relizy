import type { ResolvedRelizyConfig } from '../..'
import type { PackageSet } from '../../package-sets'
import type { ServerContext } from '../context'
import { existsSync } from 'node:fs'

import { join } from 'node:path'
import { logger } from '@maz-ui/node'
import { detectGitProvider, getCurrentGitBranch, getLastTag, redactSecrets } from '@relizy/core'
import { listProfiles, readPackageJson } from '../..'
import { findOutdatedRules } from '../../agents'
import { readPackageSets, relativePath } from '../../package-sets'
import { code, codeList, tableCell } from '../markdown'
import { listConfigNames, loadProjectConfig } from '../runtime'
import { stringifyConfigValue } from './get-config-option'
import { configArgSchema } from './project'
import { defineTool } from './types'

function safely<T>(read: () => T): T | undefined {
  try {
    return read()
  }
  catch {
    return undefined
  }
}

function describeRoot(config: ResolvedRelizyConfig): string {
  const rootPackage = readPackageJson(config.cwd)

  if (!rootPackage) {
    return code(config.cwd)
  }

  return `${code(config.cwd)}, ${code(rootPackage.name)} ${rootPackage.version}${rootPackage.private ? ' (private)' : ''}`
}

function describeConfigs(cwd: string, loaded: string | undefined): string {
  const names = listConfigNames(cwd)

  if (names.length === 0) {
    return 'no relizy config file, the defaults apply (`relizy init` creates one)'
  }

  return `${codeList(names)} (loaded: ${code(loaded ?? 'relizy')})`
}

async function describeGit(config: ResolvedRelizyConfig): Promise<string> {
  const branch = safely(() => getCurrentGitBranch(config.cwd)) ?? 'unknown'
  const lastTag = await getLastTag({ cwd: config.cwd, logger })
  const provider = config.repo?.provider ?? detectGitProvider(config.cwd)
  const repository = config.repo?.repo
    ? ` (${code(config.repo.repo)})`
    : ''
  const hosting = provider
    ? `, provider ${provider}`
    : ''

  return `branch ${code(branch)}, last tag ${code(lastTag || 'none')}${hosting}${repository}`
}

function describeSteps(config: ResolvedRelizyConfig): string {
  return Object.entries(config.release)
    .filter(([key, value]) => typeof value === 'boolean' && key !== 'noVerify' && key !== 'clean' && (key !== 'releaseNotes' || config.releaseNotes))
    .map(([key, value]) => `${key} ${value ? 'on' : 'off'}`)
    .join(', ')
}

function describeSet(set: PackageSet, cwd: string): string[] {
  const title = set.group
    ? `## Group ${code(set.group.name)} (${set.versionMode})`
    : `## Packages (${set.versionMode})`

  if (set.packages.length === 0) {
    return [title, '', 'No package.']
  }

  return [
    title,
    '',
    '| Package | Version | Path |',
    '| --- | --- | --- |',
    ...set.packages.map(pkg => `| ${code(pkg.name)}${pkg.private ? ' (private)' : ''} | ${pkg.version} | ${code(tableCell(relativePath(cwd, pkg.path)))} |`),
  ]
}

function describeProfiles(config: ResolvedRelizyConfig): string[] {
  const profiles = listProfiles(config)

  if (profiles.length === 0) {
    return []
  }

  return [
    '## Profiles',
    '',
    'Named ways of releasing, selected with `--profile <name>` (the `profile` argument of `preview_release` and `preview_changelog`). Secrets are masked.',
    '',
    '| Profile | Description | Options |',
    '| --- | --- | --- |',
    ...profiles.map((profile) => {
      const name = profile.canary
        ? `${code(profile.name)} (canary)`
        : code(profile.name)
      const settings = profile.settings.map(setting => `${setting.path}: ${stringifyConfigValue(setting.value)}`).join(', ')

      return `| ${name} | ${tableCell(profile.description ?? '')} | ${tableCell(settings || 'none')} |`
    }),
  ]
}

function describeAgents(cwd: string): string[] {
  const outdated = findOutdatedRules(cwd)

  if (outdated.length > 0) {
    return [
      '## Agents',
      '',
      ...outdated.map(file => `- ${code(file)} holds outdated rules of relizy: ask the user to run \`relizy mcp update\` to update them.`),
    ]
  }

  if (!existsSync(join(cwd, '.claude/rules/relizy.md')) && !existsSync(join(cwd, 'AGENTS.md'))) {
    return ['The agents of this project have no relizy rules: `relizy mcp init` writes them (Claude Code rule, AGENTS.md section) with this MCP server.']
  }

  return []
}

/** What `publish.staged` and `publish.approve` do, the auth mode aside (it depends on where the run happens) */
function describeStaged(config: Awaited<ReturnType<typeof loadProjectConfig>>): string {
  const { staged, approve } = config.publish
  if (!staged) {
    return 'off, the versions are published directly (`publish.staged`)'
  }
  const what = staged === true
    ? 'every version except canaries'
    : [staged.tags && `the dist-tags ${codeList(staged.tags)}`, staged.packages && `the packages ${codeList(staged.packages)}`].filter(Boolean).join(' of ')
  const approval = approve === false
    ? 'approved later (`relizy stage approve`, npmjs.com)'
    : approve === true
      ? 'approved by `relizy release` without asking, with one 2FA, outside CI'
      : 'approved by `relizy release` after a question, with one 2FA, outside CI'
  return `on npmjs, ${what} staged, not installable until ${approval}. Check \`list_staged_versions\` before saying a release is out`
}

export async function getProject(context: ServerContext, { config: configName }: { config?: string }): Promise<string> {
  const config = await loadProjectConfig({ config: configName, cwd: context.cwd })
  const sets = readPackageSets(config)
  const modes = sets.map(set => set.group
    ? `${code(set.group.name)} group in ${set.versionMode} mode`
    : set.versionMode).join(', ')
  const agents = describeAgents(config.cwd)
  const profiles = describeProfiles(config)

  return [
    `# relizy project (relizy ${context.version})`,
    '',
    `- **Root:** ${describeRoot(config)}`,
    `- **Config:** ${describeConfigs(config.cwd, configName)}`,
    `- **Version mode:** ${modes}`,
    `- **Git:** ${await describeGit(config)}`,
    `- **Steps of \`relizy release\`:** ${describeSteps(config)}`,
    `- **Staged publishing:** ${describeStaged(config)}`,
    ...sets.flatMap(set => [
      '',
      ...describeSet(set, config.cwd),
    ]),
    ...(profiles.length > 0
      ? ['', ...profiles]
      : []),
    ...(agents.length > 0
      ? ['', ...agents]
      : []),
    '',
    '## Resolved config',
    '',
    'Secrets are masked, hooks are not shown (the MCP server never runs them).',
    '',
    '```json',
    stringifyConfigValue({
      ...redactSecrets(config),
      hooks: undefined,
      cwd: undefined,
    }, 2)!,
    '```',
    '',
    'Next: `preview_release` to see what the next release bumps, `get_config_option({ path })` for an option.',
  ].join('\n')
}

export const getProjectTool = defineTool({
  name: 'get_project',
  title: 'Read the relizy project',
  description: 'Describe how relizy releases this project: its config files, the version mode or the version groups, the packages released by each group with their current version, the git branch and last tag, the steps of `relizy release`, the release profiles (`profiles`, for `--profile`), and the resolved config (defaults merged, secrets masked). Read-only: no hook runs.',
  inputSchema: {
    config: configArgSchema,
  },
  run: getProject,
})
