import type { ReleaseNotesStepData } from '../core/events'
import type { ReleaseNotesOptions } from '../types'
import { logger } from '@maz-ui/node'
import { plural, withGitCache } from '@relizy/core'
import { assertVersionGroupsOption, executeHook, loadRelizyConfig } from '../core'
import { aiSafetyCheck, applyAIOverride } from '../core/ai'
import { runWithEvents } from '../core/events'
import { assertReleaseNotePackages, getReleaseNotes, writeReleaseNotes } from '../core/release-notes'
import { setRecordedNotes } from '../core/release-notes/provider'
import { runCommand } from './run-command'

function describeNotes({ notes }: ReleaseNotesStepData): string {
  return notes.length === 0
    ? 'No release note to write'
    : notes.map(({ file, kept }) => kept
        ? `${file} (kept)`
        : file).join(', ')
}

/** The notes of the config, checked: their names, their packages */
function getCheckedNotes(config: Parameters<typeof getReleaseNotes>[0], only: string[] | undefined) {
  const options = getReleaseNotes(config)
  if (!options) {
    throw new Error('No release note to write: set releaseNotes in the config of relizy')
  }

  const names = options.notes.map(({ name }) => name)
  const unknown = only?.filter(name => !names.includes(name)) ?? []
  if (unknown.length > 0) {
    throw new Error(`Unknown release note "${unknown.join('", "')}" (the ones of releaseNotes.notes: ${names.join(', ')})`)
  }

  assertReleaseNotePackages({ config, options })
  return options
}

/**
 * Write the release notes (`releaseNotes`): the ones of the current versions,
 * or of the range asked. A file already there is kept, unless `overwrite`.
 */
export function releaseNotes(options: Partial<ReleaseNotesOptions> = {}): Promise<ReleaseNotesStepData> {
  return runWithEvents(options.onProgress, () => withGitCache(() => runReleaseNotes(options)))
}

function runReleaseNotes(options: Partial<ReleaseNotesOptions>): Promise<ReleaseNotesStepData> {
  return runCommand({
    name: 'release-notes',
    label: 'Release notes',
    errorMessage: 'Error writing the release notes!',
    hook: 'release-notes',
    options,
    loadConfig: async () => {
      const config = await loadRelizyConfig({
        configFile: options.configName,
        profile: options.profile,
        baseConfig: options.config,
        overrides: {
          from: options.from,
          to: options.to,
          logLevel: options.logLevel,
          safetyCheck: options.safetyCheck,
          monorepo: options.privatePackages !== undefined
            ? { privatePackages: options.privatePackages }
            : undefined,
          changelog: { formatCmd: options.formatCmd },
        },
      })

      applyAIOverride(config, options.ai, { releaseNotes: true })

      return config
    },
    run: async ({ config, dryRun, ui, hookContext }) => {
      assertVersionGroupsOption({ config, groups: options.groups })
      getCheckedNotes(config, options.notes)

      await executeHook('before:release-notes', config, dryRun, hookContext)

      let written: ReleaseNotesStepData = { notes: [] }
      await ui.step({
        name: 'release-notes',
        running: 'Writing the release notes',
        done: () => describeNotes(written),
        data: () => written,
        failedData: () => written,
        run: async () => {
          written = {
            notes: await writeReleaseNotes({
              config,
              bumpResult: options.bumpResult,
              only: options.notes,
              groups: options.groups,
              overwrite: options.overwrite,
              dryRun,
              checkAI: config.safetyCheck
                ? () => aiSafetyCheck({ config })
                : undefined,
            }),
          }
          setRecordedNotes(written.notes)
        },
      })

      logger.success(`${dryRun ? '[dry run] ' : ''}Release notes completed!`)

      await executeHook('success:release-notes', config, dryRun, hookContext)

      const count = written.notes.filter(({ kept }) => !kept).length
      ui.complete(count === 0
        ? {
            message: written.notes.length > 0
              ? `Nothing written, ${plural(written.notes.length, 'release note')} already there (--overwrite to write again)`
              : 'No release note to write',
            nothing: true,
          }
        : { message: `${dryRun ? 'Previewed' : 'Wrote'} ${plural(count, 'release note')}` })

      return written
    },
  })
}
