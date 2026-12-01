import type { GitRepository } from '../../../../../tests/git-repository'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { createGitRepository } from '../../../../../tests/git-repository'
import { providerRelease } from '../provider-release'
import { release } from '../release'
import { social } from '../social'

vi.setConfig({ testTimeout: 60_000 })
vi.mock('@maz-ui/node', importActual => importActual())
vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}))

const MODES = {
  standalone: '',
  unified: `monorepo: { versionMode: 'unified', packages: ['packages/*'] },`,
  selective: `monorepo: { versionMode: 'selective', packages: ['packages/*'] },`,
  independent: `monorepo: { versionMode: 'independent', packages: ['packages/*'] },`,
  groups: `monorepo: { groups: [{ name: 'main', versionMode: 'selective', packages: ['packages/a'] }, { name: 'others', versionMode: 'independent', packages: ['packages/b', 'packages/c'] }] },`,
}
type Mode = keyof typeof MODES

describe('Given a release whose posts are made alone', () => {
  const initialCwd = process.cwd()
  let repository: GitRepository
  let remote: string
  let posts: unknown[]
  let changes = 0

  beforeEach(() => {
    posts = []
    repository = createGitRepository('relizy-social-alone-')
    remote = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-social-remote-')))
    repository.git('init', '--quiet', '--bare', remote)
    repository.git('remote', 'add', 'origin', remote)
    process.chdir(repository.cwd)
    vi.stubGlobal('fetch', vi.fn((url: unknown, init?: { body?: string }) => {
      // The other requests look up the contributors
      if (String(url).endsWith('.example')) {
        posts.push([
          url,
          JSON.parse(init!.body!),
        ])
      }
      return Promise.resolve(new Response('{}'))
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    process.chdir(initialCwd)
    repository.remove()
    rmSync(remote, { recursive: true, force: true })
  })

  function setup(mode: Mode, options = '', platform = '') {
    repository.writeJson('.', { name: 'app', version: '1.0.0', private: mode !== 'standalone' })
    if (mode !== 'standalone') {
      for (const name of ['a', 'b', 'c']) {
        repository.writeJson(`packages/${name}`, { name: `@x/${name}`, version: '1.0.0' })
      }
      repository.write('pnpm-workspace.yaml', 'packages:\n  - packages/*\n')
    }
    repository.commit('chore: init', {
      'relizy.config.mjs': `export default {
  logLevel: 'silent',
  safetyCheck: false,
  ${MODES[mode]}
  repo: { provider: 'github', domain: 'github.com', repo: 'a/b' },
  tokens: { github: 'token' },
  social: { slack: { enabled: true, ${platform} webhookUrl: 'https://slack.example' }, teams: { enabled: true, ${platform} webhookUrl: 'https://teams.example' } },
  release: { publish: false, providerRelease: false, prComment: false },
  ${options}
}\n`,
    })
    for (const tag of [
      'v1.0.0',
      ...(mode === 'standalone'
        ? []
        : ['@x/a@1.0.0', '@x/b@1.0.0', '@x/c@1.0.0']),
    ]) {
      repository.git('tag', '-a', tag, '-m', tag)
    }
    repository.git('push', '--quiet', '-u', 'origin', 'main', '--tags')
  }

  function change(...names: string[]) {
    for (const name of names) {
      repository.commit(`feat: change ${name} ${posts.length}`, { [`packages/${name}/index.js`]: `${name} ${changes++}` })
    }
    repository.git('push', '--quiet')
  }

  async function postsOf(run: () => Promise<unknown>) {
    posts = []
    await run()
    return posts
  }

  describe.each(Object.keys(MODES) as Mode[])('When the mode is %s', (mode) => {
    it.each([
      [
        ['a', 'b', 'c'],
      ],
      [
        ['a'],
      ],
      [
        ['b'],
      ],
    ])('Then the posts of %j are the ones of the release, without the commits made since', async (names) => {
      setup(mode)
      change(...names)
      const released = await postsOf(() => release({ yes: true }))
      expect(released.length).toBeGreaterThan(0)

      expect(await postsOf(() => social())).toEqual(released)

      change('c')
      expect(await postsOf(() => social())).toEqual(released)
    })

    it('Then the posts of a second release are its own', async () => {
      setup(mode)
      change('a', 'b')
      await release({ yes: true })
      change('b')
      const released = await postsOf(() => release({ yes: true }))

      expect(await postsOf(() => social())).toEqual(released)
    })
  })

  describe.each(Object.keys(MODES) as Mode[])('When the release is a prerelease or its graduation, in the mode %s', (mode) => {
    it('Then the posts are the ones of the release', async () => {
      setup(mode, '', 'onlyStable: false,')
      change('a', 'b')
      const beta = await postsOf(() => release({ yes: true, type: 'prerelease', preid: 'beta' }))
      expect(beta.length).toBeGreaterThan(0)
      expect(await postsOf(() => social())).toEqual(beta)

      change('a', 'b')
      const nextBeta = await postsOf(() => release({ yes: true, type: 'prerelease', preid: 'beta' }))
      expect(await postsOf(() => social())).toEqual(nextBeta)

      change('b')
      const stable = await postsOf(() => release({ yes: true }))
      expect(await postsOf(() => social())).toEqual(stable)
    })

    it('Then a private package and a package never released change nothing', async () => {
      setup(mode)
      if (mode !== 'standalone') {
        repository.writeJson('packages/b', { name: '@x/b', version: '1.0.0', private: true })
        repository.writeJson('packages/d', { name: '@x/d', version: '0.1.0' })
      }
      change('a', 'b', 'd')
      const released = await postsOf(() => release({ yes: true }))

      expect(await postsOf(() => social())).toEqual(released)
    })

    it('Then a tag of something else, made since, changes nothing', async () => {
      setup(mode)
      change('a', 'b')
      const released = await postsOf(() => release({ yes: true }))
      change('c')
      repository.git('tag', '-a', 'deploy-2024.1.0', '-m', 'deploy')

      expect(await postsOf(() => social())).toEqual(released)
    })

    it('Then a package already at the version, not released, is not announced', async () => {
      setup(mode)
      if (mode === 'selective' || mode === 'groups') {
        repository.writeJson('packages/c', { name: '@x/c', version: '1.1.0' })
        repository.commit('chore: version')
      }
      change('a')
      const released = await postsOf(() => release({ yes: true }))

      expect(await postsOf(() => social())).toEqual(released)
    })

    it('Then a tagBody of the project keeps the previous versions', async () => {
      setup(mode, `templates: { tagBody: 'r-{{newVersion}}' },`)
      repository.git('tag', '-a', 'r-1.0.0', 'v1.0.0^{}', '-m', 'r')
      repository.git('push', '--quiet', '--tags')
      change('a', 'b')
      const released = await postsOf(() => release({ yes: true }))

      expect(await postsOf(() => social())).toEqual(released)
    })

    it('Then the bump options of another run do not fail it', async () => {
      setup(mode, `bump: { preid: 'beta' },`)
      change('a')
      const released = await postsOf(() => release({ yes: true, type: 'prerelease' }))
      const result = await social()
      // The groups are left out of it by `release.providerRelease: false`
      const notes = await providerRelease({ dryRun: true })

      expect(released).toEqual([])
      expect(result.hasErrors).toBe(false)
      expect(notes.error).toBeUndefined()
      expect(notes.postedReleases.map(({ prerelease }) => prerelease)).toEqual(mode === 'groups'
        ? []
        : [true])
    })

    it('Then a dry run posts nothing and keeps what it announces', async () => {
      setup(mode)
      change('a', 'b')
      await release({ yes: true })
      const previews: string[] = []

      expect(await postsOf(() => social({
        dryRun: true,
        onProgress: event => event.type === 'preview' && previews.push(event.content),
      }))).toEqual([])
      expect(previews.join('\n')).toContain('1.1.0')
    })
  })

  it('When a group or a range is asked, Then follows it', async () => {
    setup('groups')
    change('a', 'b')
    await release({ yes: true })

    expect(JSON.stringify(await postsOf(() => social({
      groups: ['others'],
    })))).not.toMatch(/change a/i)
    expect(JSON.stringify(await postsOf(() => social({
      groups: ['main'],
    })))).not.toMatch(/change b/i)

    change('c')
    expect(JSON.stringify(await postsOf(() => social({
      groups: ['main'],
      to: 'HEAD~1',
    })))).toMatch(/change a/i)
  })

  it('When the last release left the group of the root version out, Then its old version is not announced again', async () => {
    setup('groups')
    change('b')
    await release({ yes: true })

    const [, card] = (await postsOf(() => social())).find(([url]: any) => url === 'https://teams.example') as [string, unknown]

    expect(posts).toHaveLength(2)
    expect(JSON.stringify(card)).toContain('@x/b 1.1.0')
    expect(JSON.stringify(posts)).not.toContain('1.0.0"')
  })
})
