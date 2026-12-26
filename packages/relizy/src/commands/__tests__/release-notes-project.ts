import type { GitRepository } from '../../../../../tests/git-repository'
import type { ReleaseNotesConfig } from '../../types'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { createGitRepository } from '../../../../../tests/git-repository'

/** The project of the specs of the release notes: three packages, in each version mode */

export const today = new Date().toISOString().slice(0, 10)
export const PRODUCT = { name: 'product', packages: ['@acme/app', '@acme/engine'], version: '@acme/app' }

/** Notes serialized in the config file: the regular expressions stay ones */
function serialize(value: unknown): string {
  if (value instanceof RegExp) {
    return String(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(serialize).join(', ')}]`
  }
  return value && typeof value === 'object'
    ? `{ ${Object.entries(value).map(([key, nested]) => [JSON.stringify(key), serialize(nested)].join(': ')).join(', ')} }`
    : JSON.stringify(value)
}

export function createNotesProject() {
  const initialCwd = process.cwd()
  const repository: GitRepository = createGitRepository()
  process.chdir(repository.cwd)

  const MODES = {
    unified: `monorepo: { versionMode: 'unified', packages: ['packages/*'] },`,
    selective: `monorepo: { versionMode: 'selective', packages: ['packages/*'] },`,
    independent: `monorepo: { versionMode: 'independent', packages: ['packages/*'] },`,
    groups: `monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/app'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/engine', 'packages/site'] },
] },`,
  }

  function writeConfig(notes: ReleaseNotesConfig | boolean | undefined, { mode = 'unified', extra = '', providerRelease = false }: { mode?: keyof typeof MODES | '', extra?: string, providerRelease?: boolean } = {}) {
    writeFileSync(join(repository.cwd, 'relizy.config.mjs'), `export default {
logLevel: 'silent',
noAuthors: true,
safetyCheck: false,
changelog: { formatCmd: false },
repo: { provider: 'github', domain: 'github.com', repo: 'acme/app' },
tokens: { github: 'token' },
release: { push: false, publish: false, social: false, prComment: false, providerRelease: ${providerRelease}, clean: false },
${notes === undefined ? '' : `releaseNotes: ${serialize(notes)},`}
${mode && MODES[mode]}
${extra}
}
`)
  }

  function writeProject(notes: ReleaseNotesConfig | boolean | undefined, options: Parameters<typeof writeConfig>[1] = {}) {
    const mode = options.mode ?? 'unified'
    writeConfig(notes, options)
    repository.writeJson('.', { name: 'root', version: '1.0.0', private: true })
    for (const name of ['app', 'engine', 'site']) {
      repository.writeJson(`packages/${name}`, { name: `@acme/${name}`, version: '1.0.0' })
    }
    repository.commit('chore: init')
    const tags = {
      'unified': ['v1.0.0'],
      'selective': ['v1.0.0'],
      'independent': ['@acme/app@1.0.0', '@acme/engine@1.0.0', '@acme/site@1.0.0'],
      'groups': ['v1.0.0', '@acme/engine@1.0.0', '@acme/site@1.0.0'],
      '': ['v1.0.0'],
    }[mode]
    for (const tag of tags) {
      repository.git('tag', '-a', tag, '-m', tag)
    }
  }

  const change = (message: string, ...packages: string[]) => repository.commit(message, Object.fromEntries(packages.map(name => [`packages/${name}/${Math.random()}.js`, message])))
  const read = (path: string) => readFileSync(join(repository.cwd, path), 'utf8')
  const has = (path: string) => existsSync(join(repository.cwd, path))
  const list = (path = 'release-notes') => has(path)
    ? readdirSync(join(repository.cwd, path)).toSorted()
    : []
  const remove = () => {
    process.chdir(initialCwd)
    repository.remove()
  }

  return { repository, writeProject, change, read, has, list, remove }
}

export type NotesProject = ReturnType<typeof createNotesProject>
