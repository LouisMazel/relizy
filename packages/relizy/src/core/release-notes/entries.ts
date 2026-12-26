import type { GitCommit } from '@relizy/core'
import type { ResolvedRelizyConfig } from '../config'
import type { ResolvedReleaseNotes } from './options'
import type { NoteRelease } from './releases'
import type { NoteEntries } from './render'
import { isAllowedCommit, NEW_PACKAGE_MARKER, runGitSync } from '@relizy/core'
import { isPullRequestCommit } from '../ai/changes'
import { groupChangelogCommits } from '../pull-requests'
import { getPackageCommits } from '../repo'
import { removeUndoneCommits } from './reverts'

/** `deps`, and `deps-dev` of Dependabot */
function isDependencyUpdate({ scope }: GitCommit): boolean {
  return /^deps(?:-dev)?$/.test(scope)
}

/** The commits of several packages, once each, the newest first as git lists them */
function mergeCommits(commits: GitCommit[], { cwd, to }: { cwd: string, to: string }): GitCommit[] {
  const unique = [
    ...new Map(commits.map(commit => [commit.hash ?? commit.shortHash, commit])).values(),
  ]
  const positions = new Map(runGitSync(['rev-list', to], { cwd }).split('\n').map((hash, index) => [hash, index]))

  return unique.toSorted((a, b) => (positions.get(a.hash ?? '') ?? 0) - (positions.get(b.hash ?? '') ?? 0))
}

/** The types with the ones turned off (`chore: false`), whose dependency updates are read too */
function getReadTypes(types: ResolvedRelizyConfig['types']): ResolvedRelizyConfig['types'] {
  return Object.fromEntries(Object.entries(types).map(([type, options]) => [
    type,
    options || { title: type },
  ]))
}

async function getNoteCommits({ config, options, release, dryRun }: { config: ResolvedRelizyConfig, options: ResolvedReleaseNotes, release: NoteRelease, dryRun: boolean }): Promise<GitCommit[]> {
  const commits: GitCommit[] = []
  for (const { pkg, config: packageConfig, from, to } of release.sources) {
    commits.push(...removeUndoneCommits(await getPackageCommits({
      pkg,
      from,
      to,
      config: options.dependencies
        ? { ...packageConfig, types: getReadTypes(packageConfig.types), includeDepsCommits: true }
        : packageConfig,
      changelog: true,
      dryRun,
    }), { from, to, cwd: config.cwd }))
  }

  const isKept = (commit: GitCommit) => isAllowedCommit({
    commit,
    type: config.types[commit.type],
    changelog: true,
    includeDeps: config.includeDepsCommits,
  }) || (options.dependencies && isDependencyUpdate(commit))

  return release.sources.length > 1
    ? mergeCommits(commits.filter(isKept), { cwd: config.cwd, to: release.to })
    : commits.filter(isKept)
}

/** The changes of a note: one per pull request, whatever the packages it changes, and one per breaking change */
export async function getNoteEntries({ config, options, release, dryRun }: {
  config: ResolvedRelizyConfig
  options: ResolvedReleaseNotes
  release: NoteRelease
  dryRun: boolean
}): Promise<NoteEntries> {
  const starts = new Set(release.sources.map(({ from }) => from))
  const lines = await groupChangelogCommits({
    commits: await getNoteCommits({ config, options, release, dryRun }),
    config: {
      ...config,
      changelog: { ...config.changelog, groupByPr: true },
    },
    // The rules of the root changelog: the type and the title of the pull request
    packagePath: config.cwd,
    // With several starts, the pull requests are read in the whole history
    from: starts.size === 1
      ? [...starts][0]!
      : NEW_PACKAGE_MARKER,
    to: release.to,
  })
  const types = new Set(options.types.map(({ type }) => type))
  const hasSection = (line: GitCommit) => types.has(line.type) && !isDependencyUpdate(line)
  const isTold = (line: GitCommit) => hasSection(line) && !line.isBreaking
  // As the changelogs, the oldest first. A pull request the note does not tell
  // (`docs: ...`) can hold a fix: its own commits tell it.
  const changes = lines.flatMap(line => isPullRequestCommit(line) && !hasSection(line)
    ? [line, ...line.commits.filter(isTold)]
    : [line]).toReversed()
  const listed = changes.filter(isTold)

  return {
    breaking: changes.filter(line => line.isBreaking),
    sections: options.types.map(({ type, title }) => {
      const typeConfig = config.types[type]

      return {
        type,
        title: title ?? (typeof typeConfig === 'object'
          ? typeConfig.title
          : type),
        lines: listed.filter(line => line.type === type),
      }
    }),
    dependencies: options.dependencies
      ? changes.filter(line => !line.isBreaking && isDependencyUpdate(line))
      : [],
  }
}
