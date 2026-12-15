import type { GitRepository } from '../../../../../tests/git-repository'
import type { AIGenerateRequest } from '../../core/ai/provider'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGitRepository } from '../../../../../tests/git-repository'
import { createGithubRelease } from '../../../../core/src/github-api'
import { bump } from '../bump'
import { changelog } from '../changelog'
import { providerRelease } from '../provider-release'
import { release } from '../release'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

vi.mock('../../../../core/src/github-api', async importActual => ({
  ...await importActual<typeof import('../../../../core/src/github-api')>(),
  createGithubRelease: vi.fn(),
}))

const requests: AIGenerateRequest[] = []
vi.mock('../../core/ai/registry', () => ({
  getAIProvider: () => ({
    name: 'fake',
    safetyCheck: () => {},
    // Never the same text twice, as a model
    generate: (_config: unknown, request: AIGenerateRequest) => {
      requests.push(request)
      const ids = [
        ...request.prompt.matchAll(/<change id="(\d+)"/g),
      ].map(([, id]) => id)
      return Promise.resolve({
        text: ids.length > 0
          ? ids.map(id => `<change id="${id}"><summary>Text ${requests.length}.${id}</summary><point>A point.</point></change>`).join('')
          : `### Whole\n\n- Text ${requests.length}`,
      })
    },
  }),
}))

/**
 * `relizy provider-release` alone, after a release whose provider releases were
 * not created: the notes have the text committed in the CHANGELOG.md
 */
describe('Given provider-release alone after a release', () => {
  let repository: GitRepository
  let initialCwd: string

  beforeEach(() => {
    requests.length = 0
    vi.mocked(createGithubRelease).mockReset().mockResolvedValue({ id: 'id', html_url: 'https://github.com' } as any)
    initialCwd = process.cwd()
    repository = createGitRepository()
    process.chdir(repository.cwd)
  })
  afterEach(() => {
    process.chdir(initialCwd)
    repository.remove()
  })

  function writeConfig(monorepo: string, { ai = '', options = '' } = {}) {
    writeFileSync(join(repository.cwd, 'relizy.config.mjs'), `export default {
logLevel: 'silent',
safetyCheck: false,
noAuthors: true,
changelog: { formatCmd: false },
repo: { provider: 'github', domain: 'github.com', repo: 'acme/app' },
tokens: { github: 'token' },
release: { push: false, publish: false, social: false, prComment: false },
ai: { changelog: { enabled: true }, providerRelease: { enabled: true }, ${ai} },
${monorepo}
${options}
}
`)
  }

  function writePackages(version = '1.0.0') {
    repository.writeJson('.', { name: 'root', version, private: true })
    repository.writeJson('packages/a', { name: 'a', version })
    repository.writeJson('packages/b', { name: 'b', version })
  }

  /** The first release, then the commits of the next one */
  function commitRelease(tags: string[]) {
    repository.commit('chore: init')
    for (const tag of tags) {
      repository.git('tag', '-a', tag, '-m', tag)
    }
    repository.commit('feat: add a', { 'packages/a/index.js': 'a', 'index.js': 'a' })
    repository.commit('fix: fix b', { 'packages/b/index.js': 'b' })
  }

  const readChangelog = (path = '.') => readFileSync(join(repository.cwd, path, 'CHANGELOG.md'), 'utf8')
  const getNotes = () => vi.mocked(createGithubRelease).mock.calls.map(([, { tag_name, body }]) => ({ tag: tag_name, body: body ?? '' }))

  /** The lines of the changes: not the titles nor the compare links */
  const getBullets = (text: string) => text.split('\n').filter(line => /^\s*- /.test(line))

  /** The commands of a release, each in its own run: nothing is shared in memory */
  async function releaseInSeveralRuns({ ai, beforeNotes }: { ai?: boolean, beforeNotes?: () => void } = {}) {
    const bumpResult = await bump({ yes: true })
    if (!bumpResult.bumped) {
      throw new Error('Nothing bumped')
    }
    await changelog({ bumpResult, ai })
    const calls = requests.length
    beforeNotes?.()
    await providerRelease({ bumpResult })

    return { calls, callsAlone: requests.length - calls }
  }

  it('When the project is a single package, Then the notes have the text of its changelog', async () => {
    repository.writeJson('.', { name: 'app', version: '1.0.0' })
    writeConfig('')
    commitRelease(['v1.0.0'])

    expect(await releaseInSeveralRuns()).toEqual({ calls: 1, callsAlone: 0 })
    expect(getNotes().map(({ tag }) => tag)).toEqual(['v1.1.0'])
    expect(getBullets(getNotes()[0]!.body)).toEqual(getBullets(readChangelog()))
    expect(getNotes()[0]!.body).toContain('Text 1.1')
  })

  it.each(['unified', 'selective'])('When the mode is %s, Then the notes have the text of the root changelog', async (versionMode) => {
    writePackages()
    writeConfig(`monorepo: { versionMode: '${versionMode}', packages: ['packages/*'] },`)
    commitRelease(['v1.0.0'])
    const { callsAlone } = await releaseInSeveralRuns()

    expect(callsAlone).toBe(0)
    expect(getNotes().map(({ tag }) => tag)).toEqual(['v1.1.0'])
    expect(getBullets(getNotes()[0]!.body)).toEqual(getBullets(readChangelog()))
  })

  it('When the mode is independent, Then each note has the text of the changelog of its package', async () => {
    writePackages()
    writeConfig('monorepo: { versionMode: \'independent\', packages: [\'packages/*\'] },')
    commitRelease(['a@1.0.0', 'b@1.0.0'])
    const { callsAlone } = await releaseInSeveralRuns()
    const notes = getNotes()

    expect(callsAlone).toBe(0)
    expect(notes.map(({ tag }) => tag).toSorted()).toEqual(['a@1.1.0', 'b@1.0.1'])
    expect(getBullets(notes.find(({ tag }) => tag.startsWith('a@'))!.body)).toEqual(getBullets(readChangelog('packages/a')))
    expect(getBullets(notes.find(({ tag }) => tag.startsWith('b@'))!.body)).toEqual(getBullets(readChangelog('packages/b')))
  })

  it('When there are version groups, Then each one follows its own changelog, and its own ai options', async () => {
    writePackages()
    writeConfig(`monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/a'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/b'], ai: { changelog: { enabled: false } } },
] },`)
    commitRelease(['v1.0.0', 'b@1.0.0'])
    const { callsAlone } = await releaseInSeveralRuns()
    const notes = getNotes()

    // The changelog of the second group is raw: its notes are written by the AI
    expect(callsAlone).toBe(1)
    expect(notes.map(({ tag }) => tag).toSorted()).toEqual(['b@1.0.1', 'v1.1.0'])
    expect(notes.find(({ tag }) => tag === 'v1.1.0')!.body).toContain('Text 1.1')
    expect(readChangelog()).toContain('Text 1.1')
    expect(readChangelog('packages/b')).toContain('Fix b')
  })

  describe('When the text of the changelog cannot be reused', () => {
    beforeEach(() => {
      repository.writeJson('.', { name: 'app', version: '1.0.0' })
    })

    it.each([
      [
        'the prompts differ',
        { ai: 'extraGuidelines: { providerRelease: "Be brief." }' },
      ],
      [
        'only one has a prompt of the project',
        { ai: 'systemPromptOverrides: { providerRelease: "Mine" }' },
      ],
      [
        'ai.changelog is off',
        { ai: 'changelog: { enabled: false }' },
      ],
      [
        'a hook changes the file',
        { options: 'hooks: { "generate:changelog": (c, d, { changelog }) => changelog + "Thanks!" },' },
      ],
      [
        'the title does not tell the version',
        { options: 'templates: { changelogTitle: "{{date}}" },' },
      ],
    ])('Then the AI is called: %s', async (_, options) => {
      writeConfig('', options)
      commitRelease(['v1.0.0'])

      expect((await releaseInSeveralRuns()).callsAlone).toBe(1)
    })

    it('Then the AI is called when the entry is missing', async () => {
      writeConfig('')
      commitRelease(['v1.0.0'])
      const { callsAlone } = await releaseInSeveralRuns({
        beforeNotes: () => writeFileSync(join(repository.cwd, 'CHANGELOG.md'), '# Changelog\n'),
      })

      expect(callsAlone).toBe(1)
    })

    it('Then the AI is called when the entry is raw', async () => {
      writeConfig('')
      commitRelease(['v1.0.0'])

      expect(await releaseInSeveralRuns({ ai: false })).toEqual({ calls: 0, callsAlone: 1 })
    })
  })

  it('When a prompt of the project writes both, Then the whole text is reused', async () => {
    repository.writeJson('.', { name: 'app', version: '1.0.0' })
    writeConfig('', { ai: 'systemPromptOverrides: { changelog: "Mine", providerRelease: "Mine" }' })
    commitRelease(['v1.0.0'])

    expect(await releaseInSeveralRuns()).toEqual({ calls: 1, callsAlone: 0 })
    expect(getNotes()[0]!.body).toContain('- Text 1')
  })

  describe('When the release is tagged and the command is run without bump result', () => {
    /** The release stops before its provider releases, then commits are made, then they are created alone */
    async function relaunch(options: Parameters<typeof providerRelease>[0] = {}) {
      await release({ yes: true, providerRelease: false })
      const calls = requests.length
      repository.commit('feat: later', { 'packages/a/later.js': 'later', 'later.js': 'later' })
      await providerRelease(options)

      return requests.length - calls
    }

    it.each([
      ['alone', {}],
      [
        'with --from',
        { from: 'v1.0.0' },
      ],
    ])('Then a single package gets the release of its version: %s', async (_, options) => {
      repository.writeJson('.', { name: 'app', version: '1.0.0' })
      writeConfig('')
      commitRelease(['v1.0.0'])

      expect(await relaunch(options)).toBe(0)
      expect(getNotes().map(({ tag }) => tag)).toEqual(['v1.1.0'])
      expect(getBullets(getNotes()[0]!.body)).toEqual(getBullets(readChangelog()))
      expect(getNotes()[0]!.body).toContain('compare/v1.0.0...v1.1.0')
    })

    it.each(['unified', 'selective'])('Then the mode %s gets the release of the root version', async (versionMode) => {
      writePackages()
      writeConfig(`monorepo: { versionMode: '${versionMode}', packages: ['packages/*'] },`)
      commitRelease(['v1.0.0'])

      expect(await relaunch()).toBe(0)
      expect(getNotes().map(({ tag }) => tag)).toEqual(['v1.1.0'])
      expect(getBullets(getNotes()[0]!.body)).toEqual(getBullets(readChangelog()))
    })

    it('Then the mode independent only gets the packages of the last release', async () => {
      writePackages()
      writeConfig('monorepo: { versionMode: \'independent\', packages: [\'packages/*\'] },')
      repository.commit('chore: init')
      for (const tag of ['a@1.0.0', 'b@1.0.0']) {
        repository.git('tag', '-a', tag, '-m', tag)
      }
      repository.commit('feat: add a', { 'packages/a/index.js': 'a' })

      expect(await relaunch()).toBe(0)
      expect(getNotes().map(({ tag }) => tag)).toEqual(['a@1.1.0'])
      expect(getBullets(getNotes()[0]!.body)).toEqual(getBullets(readChangelog('packages/a')))
    })

    it('Then the groups only get what the last release released', async () => {
      writePackages()
      writeConfig(`monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/a'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/b'], changelog: { rootChangelog: false } },
] },`)
      commitRelease(['v1.0.0', 'b@1.0.0'])
      expect(await relaunch()).toBe(0)
      expect(getNotes().map(({ tag }) => tag).toSorted()).toEqual(['b@1.0.1', 'v1.1.0'])
    })

    it('Then a group left out of the last release gets no release', async () => {
      writePackages()
      writeConfig(`monorepo: { groups: [
  { name: 'main', versionMode: 'selective', packages: ['packages/a'] },
  { name: 'tools', versionMode: 'independent', packages: ['packages/b'], changelog: { rootChangelog: false } },
] },`)
      repository.commit('chore: init')
      for (const tag of ['v1.0.0', 'b@1.0.0']) {
        repository.git('tag', '-a', tag, '-m', tag)
      }
      repository.commit('fix: fix b', { 'packages/b/index.js': 'b' })
      await release({ yes: true, providerRelease: false })
      await providerRelease({})

      expect(getNotes().map(({ tag }) => tag)).toEqual(['b@1.0.1'])
    })

    it('Then a stable version starts at the previous stable one, a prerelease at the previous prerelease', async () => {
      repository.writeJson('.', { name: 'app', version: '1.0.0' })
      writeConfig('', { ai: 'onlyStable: false' })
      commitRelease(['v1.0.0'])
      await release({
        yes: true,
        providerRelease: false,
        type: 'prerelease',
        preid: 'beta',
      })
      repository.commit('fix: second', { 'second.js': '' })
      await release({
        yes: true,
        providerRelease: false,
        type: 'prerelease',
        preid: 'beta',
      })
      await providerRelease({})
      await release({ yes: true, providerRelease: false, type: 'release' })
      await providerRelease({})

      const compares = getNotes().map(({ body }) => /compare\/(\S+?)\)/.exec(body)![1])
      expect(compares).toEqual(['v1.1.0-beta.0...v1.1.0-beta.1', 'v1.0.0...v1.1.0'])
    })
  })
})
