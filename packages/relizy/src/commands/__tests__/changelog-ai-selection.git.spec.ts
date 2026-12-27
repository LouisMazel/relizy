import type { GitRepository } from '../../../../../tests/git-repository'
import type { AIGenerateRequest } from '../../core/ai/provider'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { logger } from '@maz-ui/node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGitRepository } from '../../../../../tests/git-repository'
import { changelog } from '../changelog'
import { release } from '../release'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

const { requests, safetyCheck } = vi.hoisted(() => ({
  requests: [] as AIGenerateRequest[],
  safetyCheck: vi.fn(),
}))
vi.mock('../../core/ai/registry', () => ({
  getAIProvider: () => ({
    name: 'fake',
    safetyCheck,
    generate: (_config: unknown, request: AIGenerateRequest) => {
      requests.push(request)
      return Promise.resolve({
        text: [
          ...request.prompt.matchAll(/<change id="(\d+)"/g),
        ].map(([, id]) => `<change id="${id}"><summary>Written by the AI</summary></change>`).join(''),
      })
    },
  }),
}))

const AI = 'Written by the AI'

/** `ai.changelog.root` and `ai.changelog.packages`: the changelogs the AI rewrites */
describe('Given the changelogs selected for the AI', { timeout: 30_000 }, () => {
  let repository: GitRepository
  let initialCwd: string

  beforeEach(() => {
    requests.length = 0
    safetyCheck.mockReset()
    initialCwd = process.cwd()
    repository = createGitRepository()
    process.chdir(repository.cwd)
  })
  afterEach(() => {
    process.chdir(initialCwd)
    repository.remove()
  })

  function writeProject({ monorepo, changelogAI, hooks = '', isIndependent = false }: { monorepo: string, changelogAI: string, hooks?: string, isIndependent?: boolean }) {
    writeFileSync(join(repository.cwd, 'relizy.config.mjs'), `export default {
logLevel: 'silent',
noAuthors: true,
changelog: { formatCmd: false },
repo: { provider: 'github', domain: 'github.com', repo: 'acme/app' },
tokens: { github: 'token' },
release: { push: false, publish: false, social: false, prComment: false, providerRelease: false },
ai: { changelog: ${changelogAI} },
${monorepo}
${hooks}
}
`)
    repository.writeJson('.', { name: 'root', version: '1.0.0', private: true })
    repository.writeJson('packages/a', { name: 'a', version: '1.0.0' })
    repository.writeJson('packages/b', { name: '@acme/b', version: '1.0.0' })
    repository.commit('chore: init')
    for (const tag of isIndependent ? ['a@1.0.0', '@acme/b@1.0.0'] : ['v1.0.0']) {
      repository.git('tag', '-a', tag, '-m', tag)
    }
    repository.commit('feat: add a', { 'packages/a/index.js': 'a' })
    repository.commit('fix: fix b', { 'packages/b/index.js': 'b' })
  }

  const read = (path: string) => existsSync(join(repository.cwd, path, 'CHANGELOG.md'))
    ? readFileSync(join(repository.cwd, path, 'CHANGELOG.md'), 'utf8')
    : ''
  /** The changelogs written by the AI */
  const getRewritten = () => ['.', 'packages/a', 'packages/b'].filter(path => read(path).includes(AI))

  const modeOf = (versionMode: string) => `monorepo: { versionMode: '${versionMode}', packages: ['packages/*'] },`

  it.each([
    ['unified', '{ enabled: true }', ['.', 'packages/a', 'packages/b'], 1],
    ['unified', '{ enabled: true, packages: false }', ['.'], 1],
    ['selective', '{ enabled: true, packages: false }', ['.'], 1],
    ['unified', '{ enabled: true, root: false, packages: ["a"] }', ['packages/a'], 1],
    ['selective', '{ enabled: true, root: false, packages: ["@acme/*"] }', ['packages/b'], 1],
    ['selective', '{ enabled: true, root: false, packages: ["*"] }', ['packages/a', 'packages/b'], 2],
    ['independent', '{ enabled: true }', ['.', 'packages/a', 'packages/b'], 2],
    ['independent', '{ enabled: true, packages: false }', ['.'], 2],
    ['independent', '{ enabled: true, root: false, packages: ["a"] }', ['packages/a'], 1],
    ['unified', '{ enabled: true, root: false, packages: false }', [], 0],
    ['independent', '{ enabled: true, root: false, packages: false }', [], 0],
    ['unified', '{ enabled: false, root: true, packages: ["a"] }', [], 0],
  ])('When the mode is %s with %s, Then the AI writes %j in %i call(s)', async (versionMode, changelogAI, rewritten, calls) => {
    writeProject({ monorepo: modeOf(versionMode), changelogAI, isIndependent: versionMode === 'independent' })
    await release({ yes: true })

    expect(getRewritten()).toEqual(rewritten)
    expect(requests).toHaveLength(calls)
    // The provider is only needed when a changelog is selected
    expect(safetyCheck).toHaveBeenCalledTimes(calls > 0
      ? 1
      : 0)
    // The raw ones have the text of their author
    for (const path of ['packages/a', 'packages/b'].filter(path => !rewritten.includes(path))) {
      expect(read(path)).toMatch(/Add a|Fix b/)
    }
  })

  it.each([
    // The object of a group replaces the one of the project, as before `root` and `packages`
    ['{ onlyStable: true }', '{ enabled: true }', ['.', 'packages/a']],
    ['{ enabled: true }', '{ enabled: true, packages: false }', ['.']],
    ['{ enabled: true, packages: true }', '{ enabled: true, packages: false }', ['.', 'packages/b']],
  ])('When a group has %s and the project %s, Then the AI rewrites %j', async (group, changelogAI, expected) => {
    writeProject({
      changelogAI,
      monorepo: `monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/a'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/b'], changelog: { rootChangelog: false }, ai: { changelog: ${group} } },
] },`,
    })
    repository.git('tag', '-a', '@acme/b@1.0.0', '-m', 'b', 'v1.0.0^{}')
    await release({ yes: true })

    expect(getRewritten()).toEqual(expected)
  })

  it('When the root changelog is off, Then selecting it alone needs no provider', async () => {
    writeProject({
      monorepo: `monorepo: { versionMode: 'unified', packages: ['packages/*'] },`,
      changelogAI: '{ enabled: true, packages: false }',
    })
    await changelog({ rootChangelog: false })

    expect(requests).toHaveLength(0)
    expect(safetyCheck).not.toHaveBeenCalled()
  })

  it('When the project is a single package, Then its changelog is rewritten whatever is selected', async () => {
    writeProject({ monorepo: '', changelogAI: '{ enabled: true, root: false, packages: false }' })
    await release({ yes: true })

    expect(getRewritten()).toEqual(['.'])
  })

  it('When --ai is given to relizy changelog, Then the selection stays', async () => {
    writeProject({ monorepo: modeOf('unified'), changelogAI: '{ enabled: false, packages: false }' })
    await changelog({ ai: true })

    expect(getRewritten()).toEqual(['.'])
  })

  it('When the root and the file of an independent package differ, Then generate:changelog runs on each text', async () => {
    writeProject({
      monorepo: modeOf('independent'),
      changelogAI: '{ enabled: true, packages: ["a"] }',
      hooks: 'hooks: { "generate:changelog": (c, d, { changelog }) => changelog + "\\n\\nHOOK" },',
      isIndependent: true,
    })
    await release({ yes: true })

    expect(read('.').match(/HOOK/g)).toHaveLength(2)
    expect(read('packages/a')).toContain('HOOK')
    expect(read('packages/b')).toContain('HOOK')
    expect(getRewritten()).toEqual(['.', 'packages/a'])
  })

  it('When a prerelease is not rewritten, Then generate:changelog runs once per package', async () => {
    writeProject({
      monorepo: modeOf('independent'),
      changelogAI: '{ enabled: true, packages: false }',
      hooks: 'hooks: { "generate:changelog": (c, d, { changelog }) => { globalThis.hookRuns = (globalThis.hookRuns ?? 0) + 1; return changelog } },',
      isIndependent: true,
    })
    await release({ yes: true, type: 'prerelease', preid: 'beta' })

    expect((globalThis as { hookRuns?: number }).hookRuns).toBe(2)
    expect(requests).toHaveLength(0)
  })

  it.each([{}, { groups: ['main'] }, { safetyCheck: false }])('When a pattern is for a group without AI (%j), Then only the typo is told', async (options) => {
    const warn = vi.spyOn(logger, 'warn')
    warn.mockClear()
    writeProject({
      changelogAI: '{ enabled: true, packages: ["a", "@acme/b", "typo"] }',
      monorepo: `monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/a'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/b'], ai: { changelog: { enabled: false } } },
] },`,
    })
    await release({ yes: true, ...options })

    const messages = warn.mock.calls.map(([message]) => String(message)).filter(message => message.includes('ai.changelog.packages'))
    expect(messages).toEqual(['ai.changelog.packages: no package with a changelog matches "typo"'])
  })

  it('When a pattern matches no package, Then a warning names it', async () => {
    const warn = vi.spyOn(logger, 'warn')
    writeProject({ monorepo: modeOf('unified'), changelogAI: '{ enabled: true, packages: ["a", "typo"] }' })
    await release({ yes: true })

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"typo"'))
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('"a"'))
  })
})
