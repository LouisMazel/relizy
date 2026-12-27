import type { GitRepository } from '../../../../../tests/git-repository'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { createGitRepository } from '../../../../../tests/git-repository'
import { release } from '../release'

vi.mock('@maz-ui/node', importActual => importActual())

describe('Given a first stable release after prereleases only', () => {
  let repository: GitRepository
  let initialCwd: string

  const read = (file: string) => readFileSync(join(repository.cwd, file), 'utf8')
  const version = (dir = '.') => (JSON.parse(read(join(dir, 'package.json'))) as { version: string }).version
  const prerelease = () => release({ yes: true, type: 'prerelease', preid: 'beta' })
  const configure = (versionMode: string) => writeFileSync(join(repository.cwd, 'relizy.config.mjs'), `export default {
  logLevel: 'silent',
  noAuthors: true,
  monorepo: { versionMode: '${versionMode}', packages: ['packages/*'] },
  release: { publish: false, push: false, providerRelease: false, social: false, prComment: false },
}\n`)

  beforeEach(() => {
    initialCwd = process.cwd()
    repository = createGitRepository('relizy-first-stable-')
    process.chdir(repository.cwd)
    writeFileSync(join(repository.cwd, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n')
    repository.writeJson('.', { name: 'root', version: '0.3.0', private: true })
  })

  afterEach(() => {
    process.chdir(initialCwd)
    repository.remove()
  })

  describe('When the packages are independent', () => {
    beforeEach(async () => {
      configure('independent')
      repository.writeJson('packages/old', { name: '@x/old', version: '2.0.0' })
      repository.commit('feat(old): init old')
      repository.git('tag', '-a', '@x/old@2.0.0', '-m', 'x')
      repository.writeJson('packages/new', { name: '@x/new', version: '0.3.7' })
      repository.commit('feat(new)!: add the new package', { 'packages/new/index.js': '1' })
      repository.commit('fix(old): fix the old one', { 'packages/old/index.js': '1' })
      await prerelease()
      repository.commit('fix(new): fix after the beta', { 'packages/new/index.js': '2' })
      await prerelease()
    })

    it('Then the new package gets every commit since its creation, the same version, and nothing to compare with', async () => {
      const beta = version('packages/new')
      expect(beta).toMatch(/-beta\.1$/)

      const report = await release({ yes: true })

      expect(version('packages/new')).toBe(beta.replace('-beta.1', ''))
      const [section] = read('packages/new/CHANGELOG.md').split(/^## .*beta\.1/m)
      expect(section).toContain('Add the new package')
      expect(section).toContain('Fix after the beta')
      expect(section).not.toContain('Fix the old one')

      const packages = report.release!.groups.flatMap(group => group.packages)
      expect(packages.map(({ name, oldVersion, newVersion }) => [name, oldVersion, newVersion])).toEqual([
        [
          '@x/new',
          version('packages/new'),
          version('packages/new'),
        ],
        ['@x/old', '2.0.0', '2.0.1'],
      ])
    })

    it('Then the next stable release starts at the first one', async () => {
      await release({ yes: true })
      const first = version('packages/new')
      const changelog = read('packages/new/CHANGELOG.md')
      repository.commit('fix(new): another fix', { 'packages/new/index.js': '3' })

      const report = await release({ yes: true })

      expect(report.release!.groups[0]!.packages[0]).toMatchObject({ name: '@x/new', oldVersion: first })
      const count = (text: string) => text.split('Add the new package').length
      expect(read('packages/new/CHANGELOG.md')).toContain('Another fix')
      expect(count(read('packages/new/CHANGELOG.md'))).toBe(count(changelog))
    })
  })

  it.each(['unified', 'selective'])('When the repository has one version (%s), Then it gets every commit, the same version', async (mode) => {
    configure(mode)
    repository.writeJson('packages/a', { name: '@x/a', version: '0.3.0' })
    repository.commit('chore: init')
    repository.commit('feat(a): first feature', { 'packages/a/index.js': '1' })
    await prerelease()
    repository.commit('fix(a): fix after the beta', { 'packages/a/index.js': '2' })
    await prerelease()
    const beta = version()

    const report = await release({ yes: true })

    expect(version()).toBe(beta.replace('-beta.1', ''))
    const [section] = read('CHANGELOG.md').split(/^## .*beta\.1/m)
    expect(section).toContain('First feature')
    expect(section).toContain('Fix after the beta')
    expect(report.release!.groups[0]).toMatchObject({
      oldVersion: version(),
      version: version(),
    })
  })

  it('When the tags have a template of their own, Then a stable release compares with the previous stable one', async () => {
    configure('selective')
    writeFileSync(join(repository.cwd, 'relizy.config.mjs'), read('relizy.config.mjs').replace('noAuthors', 'templates: { tagBody: "rel-{{newVersion}}" },\n  noAuthors'))
    repository.writeJson('packages/a', { name: '@x/a', version: '0.3.0' })
    repository.commit('chore: init')
    repository.git('tag', '-a', 'rel-0.3.0', '-m', 'x')
    repository.commit('feat(a): a feature', { 'packages/a/index.js': '1' })
    await prerelease()

    const report = await release({ yes: true })

    expect(report.release!.groups[0]).toMatchObject({
      oldVersion: '0.3.0',
      version: version(),
    })
  })
})
