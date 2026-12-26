import type { ReleaseNotesConfig } from '../../types'
import type { NotesProject } from './release-notes-project'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { release } from '../release'
import { releaseNotes } from '../release-notes'
import { createNotesProject, PRODUCT, today } from './release-notes-project'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

// Several releases each, in real repositories
describe('Given the packages of the release notes', { timeout: 30_000 }, () => {
  let project: NotesProject
  beforeEach(() => {
    project = createNotesProject()
  })
  afterEach(() => project.remove())

  describe('When a note gathers packages', () => {
    it('Then a change of several packages is told once, the packages out of it are not', async () => {
      project.writeProject({ notes: [PRODUCT] }, { mode: 'independent' })
      project.change('feat: share a folder', 'app', 'engine')
      project.change('fix: faster start', 'engine')
      project.change('feat: new home page', 'site')
      await release({ yes: true })

      const note = project.read('release-notes/1.1.0.md')
      expect(note.match(/Share a folder/g)).toHaveLength(1)
      expect(note).toContain('Faster start')
      expect(note).not.toContain('home page')
    })

    it.each(['independent', 'selective', 'groups'] as const)('Then in %s without its version package released, nothing is written, the next note tells it', async (mode) => {
      project.writeProject({ notes: [PRODUCT] }, { mode })
      project.change('fix: faster start', 'engine')
      await release({ yes: true })
      expect(project.list()).toEqual([])

      project.change('feat: add a menu', 'app')
      await release({ yes: true })
      const [file] = project.list()
      expect(project.read(`release-notes/${file}`)).toContain('Add a menu')
      expect(project.read(`release-notes/${file}`)).toContain('Faster start')
    })

    it('Then released packages with different versions give a dated note, never replaced', async () => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      project.change('feat: add a menu', 'app')
      project.change('fix: faster start', 'engine')
      await release({ yes: true })
      project.change('feat: add a tab', 'app')
      project.change('fix: faster stop', 'engine')
      await release({ yes: true })

      expect(project.list()).toEqual([`${today}-2.md`, `${today}.md`])
      expect(project.read(`release-notes/${today}.md`)).toMatch(new RegExp(`^# ${today}\n`))
      expect(project.read(`release-notes/${today}-2.md`)).not.toContain('Add a menu')
    })

    it('Then two packages released apart with the same version have their own note', async () => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      project.change('fix: faster start', 'app')
      await release({ yes: true })
      project.change('fix: faster stop', 'engine')
      await release({ yes: true })

      expect(project.list()).toHaveLength(2)
      expect(project.read(`release-notes/${today}-2.md`).match(/^- .*/gm)).toEqual(['- Faster stop'])

      // Each one until its own tag, and never what is not released since
      project.change('fix: not released yet', 'app')
      const { notes } = await releaseNotes({ from: 'HEAD~5', overwrite: true })
      expect(notes[0]!.content.match(/^- .*/gm)).toEqual(['- Faster start', '- Faster stop'])
      expect((await releaseNotes({ from: '@acme/app@1.0.1', overwrite: true })).notes[0]!.content.match(/^- .*/gm)).toEqual(['- Faster stop'])
    })

    it.each(['gitTag: false', 'commit: false', ''])('Then each release of the day has its dated note (%j)', async (option) => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      const path = join(project.repository.cwd, 'relizy.config.mjs')
      writeFileSync(path, readFileSync(path, 'utf8').replace('clean: false', `clean: false, ${option}`))
      project.repository.commit('chore: config')
      project.change('feat: add a menu', 'app')
      await release({ yes: true, type: 'prerelease', preid: 'beta' })
      project.change('feat: add a tab', 'engine')
      await release({ yes: true })

      expect(project.list()).toHaveLength(2)
      expect(project.read(`release-notes/${today}.md`)).toContain('Add a menu')
      expect(project.read(`release-notes/${today}-2.md`)).toContain('Add a tab')
    })

    it('Then a package never released is not in the note of the last release', async () => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      project.repository.git('tag', '-d', '@acme/site@1.0.0')
      project.change('fix: faster start', 'app')
      await release({ yes: true })
      project.change('fix: not released yet', 'site')

      expect((await releaseNotes({ overwrite: true })).notes[0]!.content.match(/^- .*/gm)).toEqual(['- Faster start'])
    })

    it('Then several notes have their own directory', async () => {
      project.writeProject({ notes: [PRODUCT, { name: 'site', packages: ['@acme/site'] }] }, { mode: 'groups' })
      project.change('feat: add a menu', 'app')
      project.change('feat: new home page', 'site')
      await release({ yes: true })

      expect(project.read('release-notes/product/1.1.0.md')).toContain('Add a menu')
      expect(project.read('release-notes/site/1.1.0.md')).toContain('New home page')
    })
  })

  describe('When the config is wrong', () => {
    it.each<[string, ReleaseNotesConfig, RegExp]>([
      ['a package that does not exist', { notes: [{ name: 'a', packages: ['typo'] }] }, /no package matches "typo"/],
      ['a version out of the packages', { notes: [{ name: 'a', packages: ['@acme/app'], version: '@acme/site' }] }, /not one of its packages/],
      ['an output without version', { output: 'note.md' }, /needs \{\{version\}\}/],
      ['an output out of the project', { output: '../{{version}}.md' }, /in the project/],
      ['the same output twice', { output: '{{version}}.md', notes: [PRODUCT, { ...PRODUCT, name: 'b' }] }, /same output/],
      ['the same name twice', { notes: [PRODUCT, PRODUCT] }, /defined twice/],
      ['an unknown type', { types: ['feature'] }, /unknown commit type "feature"/],
      ['two notes for one release', { notes: [{ ...PRODUCT, providerRelease: true }, { name: 'b', packages: ['*'], providerRelease: true }] }, /only one can be its text/],
    ])('Then %s fails before anything is written', async (_, notes, message) => {
      project.writeProject(notes)
      project.change('feat: add a menu', 'app')

      await expect(release({ yes: true })).rejects.toThrow(message)
      expect(project.repository.git('status', '--porcelain')).toBe('')
    })

    it('Then a private package tells how to version it', async () => {
      project.writeProject({ notes: [{ name: 'a', packages: ['@acme/secret'] }] })
      project.repository.writeJson('packages/secret', { name: '@acme/secret', version: '1.0.0', private: true })
      project.change('feat: add a menu', 'app')

      await expect(release({ yes: true })).rejects.toThrow(/monorepo\.privatePackages: 'release'/)
    })

    it('Then a file ignored by git fails', async () => {
      project.writeProject(true)
      project.repository.commit('feat: add', { '.gitignore': 'release-notes', 'packages/app/a.js': '' })

      await expect(release({ yes: true })).rejects.toThrow(/git ignores its file/)
    })
  })

  it('When a package is added with a version the repository already had, Then its first note does not go back to it', async () => {
    project.writeProject({ notes: [{ name: 'new', packages: ['@acme/new', '@acme/app'], version: '@acme/new' }] }, { mode: 'selective' })
    project.change('feat: add a menu', 'app')
    await release({ yes: true, releaseNotes: false })
    project.repository.writeJson('packages/new', { name: '@acme/new', version: '1.0.0' })
    project.repository.commit('chore: add a package')
    project.change('feat: first feature', 'new')
    await release({ yes: true })

    const [file] = project.list()
    expect(project.read(`release-notes/${file}`)).toContain('First feature')
    expect(project.read(`release-notes/${file}`)).not.toContain('Add a menu')
  })

  it('When a profile sets the notes, Then they are written with it', async () => {
    project.writeProject(undefined, { extra: 'profiles: { public: { releaseNotes: { types: ["feat"] } }, all: { releaseNotes: true } },' })
    project.change('feat: add a menu', 'app')
    await release({ yes: true, profile: 'public' })
    project.change('fix: repair it', 'app')
    await release({ yes: true, profile: 'all' })

    expect(project.list()).toEqual(['1.1.0.md', '1.1.1.md'])
  })
})
