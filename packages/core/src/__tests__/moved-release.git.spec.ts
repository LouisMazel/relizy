import type { GitRepository } from '../../../../tests/git-repository'
import { join } from 'node:path'
import { createGitRepository } from '../../../../tests/git-repository'
import { getOutOfRangePeers } from '../peers'
import { NEW_PACKAGE_MARKER, resolveFromTag } from '../tags'

vi.mock('@maz-ui/node', importActual => importActual())

/** A package moved on a branch, while its releases go on in its former directory */
describe('Given a package moved on a branch while main releases it in its former directory', () => {
  let repository: GitRepository

  const writePackage = (dir: string, name: string, version: string, peers = {}) => repository.writeJson(dir, {
    name,
    version,
    // Long enough for git to see the rename
    description: 'A package of the repository, whose content does not change when it moves',
    files: ['dist', 'README.md', 'LICENSE'],
    peerDependencies: peers,
  })

  function releaseAll(version: string) {
    repository.writeJson('.', { name: 'root', version, private: true })
    writePackage('packages/ads', '@x/ads', version)
    writePackage('shared/map', '@x/map', version, { '@x/ads': 'workspace:*' })
    writePackage('shared/header', '@x/header', version, { '@x/ads': 'workspace:*' })
    writePackage('packages/kept', '@x/kept', version, { '@x/ads': 'workspace:*' })
    repository.commit(`chore(release): bump version to v${version}`)
    repository.git('tag', '-a', `v${version}`, '-m', version)
  }

  beforeEach(() => {
    repository = createGitRepository('relizy-moved-release-')
    // Released on its own long ago, then with the repository
    repository.writeJson('.', { name: 'root', version: '1.0.0', private: true })
    writePackage('shared/header', '@x/header', '1.2.12')
    writePackage('packages/kept', '@x/kept', '2.2.13')
    repository.commit('chore: init')
    repository.git('tag', '-a', '@x/header@1.2.12', '-m', 'x')
    repository.git('tag', '-a', '@x/kept@2.2.13', '-m', 'x')
    releaseAll('6.20.0')

    repository.git('switch', '--quiet', '-c', 'next')
    repository.git('mv', 'shared/map', 'packages/map')
    repository.git('mv', 'shared/header', 'packages/header')
    repository.commit('chore: move the packages')
    repository.commit('feat!: something', { 'packages/map/index.js': '1', 'packages/header/index.js': '1' })

    repository.git('switch', '--quiet', 'main')
    releaseAll('6.21.0')
    repository.git('switch', '--quiet', 'next')
    repository.git('merge', '--quiet', '--no-edit', 'main')
  })

  afterEach(() => repository.remove())

  const resolve = (name: string, dir: string, { version = '6.21.0', ...options }: { version?: string, graduating?: boolean, released?: boolean } = {}) => resolveFromTag({
    cwd: repository.cwd,
    pkg: {
      name,
      version,
      path: join(repository.cwd, dir),
      private: false,
    },
    independent: true,
    graduating: false,
    tagBody: 'v{{newVersion}}',
    ...options,
  })

  it('Then the merge brings the version to the new directories', () => {
    expect(repository.git('show', 'HEAD:packages/map/package.json')).toContain('"version": "6.21.0"')
    expect(repository.git('show', 'HEAD:packages/header/package.json')).toContain('"version": "6.21.0"')
  })

  it.each([
    ['@x/map', 'packages/map'],
    ['@x/header', 'packages/header'],
    ['@x/kept', 'packages/kept'],
  ])('Then %s starts at the release of its version', async (name, dir) => {
    expect(await resolve(name, dir)).toBe('v6.21.0')
  })

  it.each([
    ['@x/map', 'packages/map'],
    ['@x/header', 'packages/header'],
    ['@x/kept', 'packages/kept'],
  ])('When %s graduates from its first prereleases, Then it starts at its last stable release', async (name, dir) => {
    repository.git('tag', '-a', `${name}@7.0.0-beta.0`, '-m', 'x')

    expect(await resolve(name, dir, { version: '7.0.0-beta.0', graduating: true })).toBe('v6.21.0')
  })

  it.each([
    ['@x/map', 'packages/map'],
    ['@x/header', 'packages/header'],
    ['@x/kept', 'packages/kept'],
  ])('When %s is read once released, Then its previous release is the one of the repository', async (name, dir) => {
    repository.git('tag', '-a', `${name}@7.0.0`, '-m', 'x')

    expect(await resolve(name, dir, { version: '7.0.0', released: true })).toBe('v6.21.0')
  })

  it('When it has a release of its own since, Then it starts there', async () => {
    writePackage('packages/header', '@x/header', '7.0.0')
    repository.commit('chore(release): 7.0.0')
    repository.git('tag', '-a', '@x/header@7.0.0', '-m', 'x')

    expect(await resolve('@x/header', 'packages/header', { version: '7.0.0' })).toBe('@x/header@7.0.0')
  })

  it('When the release is not in the history, Then it does not start there', async () => {
    repository.git('switch', '--quiet', 'main')
    releaseAll('6.22.0')
    repository.git('switch', '--quiet', 'next')

    expect(await resolve('@x/map', 'packages/map')).toBe('v6.21.0')
  })

  it('When a package is new, Then it stays new, whatever the tags of the repository', async () => {
    writePackage('packages/new', '@x/new', '6.21.0')
    repository.commit('feat: a new package')

    expect(await resolve('@x/new', 'packages/new')).toBe(NEW_PACKAGE_MARKER)
    expect(await resolve('@x/new', 'packages/new', { version: '7.0.0-beta.0', graduating: true })).toBe(NEW_PACKAGE_MARKER)
  })

  it('When a new package only had prereleases, Then its first stable version starts at its creation', async () => {
    writePackage('packages/new', '@x/new', '7.0.0-beta.0')
    repository.commit('feat: a new package')
    repository.git('tag', '-a', '@x/new@7.0.0-beta.0', '-m', 'x')

    expect(await resolve('@x/new', 'packages/new', { version: '7.0.0-beta.0', graduating: true })).toBe(NEW_PACKAGE_MARKER)
    expect(await resolve('@x/new', 'packages/new', { version: '7.0.0', released: true })).toBe(NEW_PACKAGE_MARKER)
    // The next prerelease still starts at the previous one
    expect(await resolve('@x/new', 'packages/new', { version: '7.0.0-beta.0' })).toBe('@x/new@7.0.0-beta.0')
  })

  it('When the first stable version is higher than its prereleases, Then it starts at its creation once released too', async () => {
    writePackage('packages/new', '@x/new', '1.1.0-beta.0')
    repository.commit('feat: a new package')
    repository.git('tag', '-a', '@x/new@1.1.0-beta.0', '-m', 'x')
    writePackage('packages/new', '@x/new', '2.0.0')
    repository.commit('chore(release): 2.0.0')
    repository.git('tag', '-a', '@x/new@2.0.0', '-m', 'x')

    expect(await resolve('@x/new', 'packages/new', { version: '2.0.0', released: true })).toBe(NEW_PACKAGE_MARKER)
  })

  it('When the tags of a stable version were never pushed, Then the next one still starts at the last prerelease', async () => {
    writePackage('packages/new', '@x/new', '1.0.0-beta.0')
    repository.commit('feat: a new package')
    repository.git('tag', '-a', '@x/new@1.0.0-beta.0', '-m', 'x')
    writePackage('packages/new', '@x/new', '1.0.0')
    repository.commit('chore: 1.0.0')
    writePackage('packages/new', '@x/new', '1.0.1')
    repository.commit('chore(release): 1.0.1')
    repository.git('tag', '-a', '@x/new@1.0.1', '-m', 'x')

    expect(await resolve('@x/new', 'packages/new', { version: '1.0.1', released: true })).toBe('@x/new@1.0.0-beta.0')
  })

  it('When the repository release left the package at an older version, Then it starts at the release of this version', async () => {
    repository.git('switch', '--quiet', 'main')
    repository.writeJson('.', { name: 'root', version: '6.22.0', private: true })
    writePackage('packages/ads', '@x/ads', '6.22.0')
    repository.commit('chore(release): bump version to v6.22.0')
    repository.git('tag', '-a', 'v6.22.0', '-m', 'x')
    repository.git('switch', '--quiet', 'next')
    repository.git('merge', '--quiet', '--no-edit', 'main')

    expect(await resolve('@x/map', 'packages/map')).toBe('v6.21.0')
    expect(await resolve('@x/map', 'packages/map', { version: '7.0.0-beta.0', graduating: true })).toBe('v6.21.0')
  })

  const peersOf = (dir: string, ref: string) => getOutOfRangePeers({
    packagePath: join(repository.cwd, dir),
    bumped: new Map([
      [
        '@x/ads',
        { oldVersion: '6.21.0', newVersion: '7.0.0' },
      ],
    ]),
    ref,
  })

  it.each(['packages/map', 'packages/header', 'packages/kept'])('Then the ranges %s was published with are read in the directory it had', (dir) => {
    expect(peersOf(dir, 'v6.21.0')).toEqual([
      expect.objectContaining({ dependency: '@x/ads', range: '6.21.0' }),
    ])
  })

  it('When a package was not in the release, Then it has nothing out of range', () => {
    writePackage('packages/new', '@x/new', '6.21.0', { '@x/ads': 'workspace:*' })

    expect(peersOf('packages/new', 'v6.21.0')).toEqual([])
  })
})
