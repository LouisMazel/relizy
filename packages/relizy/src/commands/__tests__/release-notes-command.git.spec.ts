import type { NotesProject } from './release-notes-project'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { previewReleaseNotes } from '../../core/release-preview'
import { providerRelease } from '../provider-release'
import { release } from '../release'
import { releaseNotes } from '../release-notes'
import { createNotesProject, PRODUCT } from './release-notes-project'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

const { posted } = vi.hoisted(() => ({ posted: [] as { tag: string, notes: string }[] }))
vi.mock('../../core/provider-releases', async (importActual) => {
  const actual = await importActual<typeof import('../../core/provider-releases')>()
  return {
    ...actual,
    postProviderReleases: (provider: object, options: object) => actual.postProviderReleases({
      ...provider,
      create: ({ release }: { release: { tag: string, notes: string } }) => {
        posted.push(release)
        return Promise.resolve()
      },
    } as never, options),
  }
})

// Several releases each, in real repositories
describe('Given the release notes command and provider releases', { timeout: 30_000 }, () => {
  let project: NotesProject
  beforeEach(() => {
    posted.length = 0
    project = createNotesProject()
  })
  afterEach(() => project.remove())

  describe('When a forbidden term is found', () => {
    it.each([
      ['a word', ['MENU'], 'add a menu', true],
      ['a part of a word', ['men'], 'add a menu', false],
      ['an accented word', ['été'], 'ouvre en été', true],
      ['a regular expression', [/ACME-\d+/g], 'add ACME-12', true],
    ])('Then %s stops the release: nothing is left', async (_, forbidden, title, isRefused) => {
      project.writeProject({ forbidden })
      project.change(`feat: ${title}`, 'app')
      const head = project.repository.git('rev-parse', 'HEAD')

      for (const dryRun of [true, false]) {
        const run = release({ yes: true, dryRun })
        if (isRefused) {
          await expect(run).rejects.toThrow(/release-notes\/1\.1\.0\.md:5/)
          expect(project.repository.git('status', '--porcelain')).toBe('')
          expect(project.repository.git('rev-parse', 'HEAD')).toBe(head)
        }
        else {
          await run
        }
      }
      expect(project.list()).toEqual(isRefused ? [] : ['1.1.0.md'])
    })

    it('Then it is searched in a file written by hand, which is not lost', async () => {
      project.writeProject({ forbidden: ['codename'] })
      project.change('feat: add a menu', 'app')
      project.repository.commit('docs: note', { 'release-notes/1.1.0.md': 'The Codename' })

      await expect(release({ yes: true })).rejects.toThrow('"Codename" (codename)')
      expect(project.read('release-notes/1.1.0.md')).toBe('The Codename')
    })
  })

  describe('When a note is the text of the provider release', () => {
    it.each(['unified', 'selective'] as const)('Then in %s the root release has it, without its title', async (mode) => {
      project.writeProject({ notes: [{ ...PRODUCT, providerRelease: true }] }, { mode, providerRelease: true })
      project.change('feat(app): add a menu', 'app')
      await release({ yes: true })

      expect(posted).toHaveLength(1)
      expect(posted[0]!.tag).toBe('v1.1.0')
      expect(posted[0]!.notes).toMatch(/^## 🚀 Enhancements\n\n- Add a menu/)
      expect(posted[0]!.notes).not.toContain('compare')
    })

    it('Then in independent only the release of its package has it', async () => {
      project.writeProject({ frontmatter: true, notes: [{ ...PRODUCT, providerRelease: true }] }, { mode: 'independent', providerRelease: true })
      project.change('feat(app): add a menu', 'app')
      project.change('feat: new home page', 'site')
      await release({ yes: true })

      const notesOf = (tag: string) => posted.find(release => release.tag === tag)!.notes
      expect(notesOf('@acme/app@1.1.0')).toMatch(/^## 🚀 Enhancements\n\n- Add a menu/)
      expect(notesOf('@acme/site@1.1.0')).toContain('compare')
    })

    it('Then a release without note keeps its changelog', async () => {
      project.writeProject({ notes: [{ ...PRODUCT, providerRelease: true }] }, { mode: 'selective', providerRelease: true })
      project.change('feat: new home page', 'site')
      await release({ yes: true })

      expect(posted[0]!.notes).toContain('compare')
    })
  })

  describe('When relizy release-notes runs alone', () => {
    async function writeReleased() {
      project.writeProject(true)
      project.change('feat: add a menu', 'app')
      await release({ yes: true })
      project.change('feat: add a tab', 'app')
      await release({ yes: true })
      project.change('fix: not released yet', 'app')
    }

    it('Then writes the last release again with overwrite, keeps it otherwise', async () => {
      await writeReleased()
      const note = project.read('release-notes/1.2.0.md')
      project.repository.write('release-notes/1.2.0.md', 'By hand')

      expect((await releaseNotes()).notes).toMatchObject([{ kept: true, content: 'By hand' }])
      expect(project.read('release-notes/1.2.0.md')).toBe('By hand')

      await releaseNotes({ overwrite: true, dryRun: true })
      expect(project.read('release-notes/1.2.0.md')).toBe('By hand')

      await releaseNotes({ overwrite: true })
      expect(project.read('release-notes/1.2.0.md')).toBe(note)
      expect(note).toContain('Add a tab')
      expect(note).not.toContain('Add a menu')
    })

    it('Then --to gives the version and the changes of this release', async () => {
      await writeReleased()
      const { notes } = await releaseNotes({ to: 'v1.1.0', overwrite: true })

      expect(notes).toMatchObject([{ version: '1.1.0', file: 'release-notes/1.1.0.md' }])
      expect(notes[0]!.content).toContain('Add a menu')
      expect(notes[0]!.content).not.toContain('Add a tab')
    })

    it('Then --to a later commit gives its last release', async () => {
      await writeReleased()

      expect((await releaseNotes({ to: 'HEAD', overwrite: true })).notes).toMatchObject([{ version: '1.2.0' }])
    })

    it('Then the last dated note of the day is kept, or replaced with overwrite', async () => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      for (const name of ['menu', 'tab']) {
        project.change(`feat: add a ${name}`, 'app')
        project.change('fix: faster start', 'engine')
        await release({ yes: true })
      }
      const [second, first] = project.list()

      expect((await releaseNotes()).notes).toMatchObject([{ file: `release-notes/${second}`, kept: true }])
      expect((await releaseNotes({ overwrite: true })).notes).toMatchObject([{ file: `release-notes/${second}`, content: expect.stringContaining('Add a tab') }])
      expect(project.read(`release-notes/${first}`)).toContain('Add a menu')
      expect(project.list()).toHaveLength(2)
    })

    it('Then a dated note keeps its file, before and after its release', async () => {
      project.writeProject({ notes: [{ name: 'tools', packages: ['@acme/*'] }] }, { mode: 'independent' })
      const bumpTo = (version: string) => project.repository.writeJson('packages/app', { name: '@acme/app', version })
      project.change('feat: add a menu', 'app')
      await release({ yes: true })
      const [first] = project.list()

      // Bumped, not released yet
      project.change('feat: add a tab', 'app')
      bumpTo('1.2.0')
      for (const options of [{}, { overwrite: true }, {}]) {
        await releaseNotes(options)
      }
      expect(project.list()).toHaveLength(2)
      const second = project.list().find(file => file !== first)!
      expect(project.read(`release-notes/${second}`)).toContain('Add a tab')

      // By hand, then released
      bumpTo('1.1.0')
      project.repository.write(`release-notes/${second}`, 'By hand')
      project.repository.commit('docs: note')
      await release({ yes: true })
      expect(project.list()).toHaveLength(2)
      expect(project.read(`release-notes/${second}`)).toBe('By hand')

      // The first one again, then a release without note
      await releaseNotes({ to: '@acme/app@1.1.0', overwrite: true })
      expect(project.read(`release-notes/${first}`)).toContain('Add a menu')
      expect(project.read(`release-notes/${second}`)).toBe('By hand')
      project.change('feat: add a grid', 'app')
      await release({ yes: true, releaseNotes: false })
      for (const options of [{}, { overwrite: true }]) {
        await releaseNotes(options)
      }
      expect(project.list()).toHaveLength(3)
    })

    it('Then tells the changes of a version not tagged yet', async () => {
      await writeReleased()
      project.repository.writeJson('packages/app', { name: '@acme/app', version: '1.3.0' })
      for (const [dir, name] of [['.', 'root'], ['packages/engine', '@acme/engine'], ['packages/site', '@acme/site']]) {
        project.repository.writeJson(dir!, { name, version: '1.3.0', ...(dir === '.' && { private: true }) })
      }
      const { notes } = await releaseNotes()

      expect(notes[0]).toMatchObject({ version: '1.3.0' })
      expect(notes[0]!.content).toContain('Not released yet')
    })

    it('Then a directory it cannot write says so, and changes nothing', async () => {
      project.writeProject(true)
      project.repository.commit('feat: add a menu', { 'release-notes': 'a file', 'packages/app/a.js': '' })
      const head = project.repository.git('rev-parse', 'HEAD')

      await expect(release({ yes: true })).rejects.toThrow(/EEXIST|ENOTDIR.*mkdir/)
      expect(project.repository.git('status', '--porcelain')).toBe('')
      expect(project.repository.git('rev-parse', 'HEAD')).toBe(head)
    })

    it('Then refuses an unknown note', async () => {
      await writeReleased()
      await expect(releaseNotes({ notes: ['typo'] })).rejects.toThrow('Unknown release note "typo"')
    })

    it('Then the package of the version gives the note of a range it did not change', async () => {
      project.writeProject({ notes: [PRODUCT] }, { mode: 'independent' })
      project.repository.writeJson('packages/app', { name: '@acme/app', version: '1.0.0', dependencies: { '@acme/engine': 'workspace:*' } })
      project.repository.commit('chore: depend on the engine')
      // The range is read at the last release
      project.repository.git('tag', '-f', '-a', '@acme/app@1.0.0', '-m', 'app')
      project.change('feat: faster start', 'engine')
      await release({ yes: true })
      const [file] = project.list()
      expect(project.read(`release-notes/${file}`)).toContain('Faster start')

      const { notes } = await releaseNotes({ from: '@acme/app@1.0.0', to: `@acme/app@${file!.replace('.md', '')}`, overwrite: true })
      expect(notes).toMatchObject([{ file: `release-notes/${file}` }])
      expect(notes[0]!.content).toContain('Faster start')
    })

    it('Then only the notes it writes are formatted', async () => {
      const formatCmd = 'node format.cjs {{files}}'
      project.writeProject(true)
      project.repository.commit('chore: format', { 'format.cjs': 'for (const file of process.argv.slice(2)) require("fs").appendFileSync(file, "FORMATTED")' })
      project.change('feat: add a menu', 'app')
      await release({ yes: true })
      await releaseNotes({ formatCmd })
      expect(project.read('release-notes/1.1.0.md')).not.toContain('FORMATTED')

      await releaseNotes({ formatCmd: false, overwrite: true })
      expect(project.read('release-notes/1.1.0.md')).not.toContain('FORMATTED')

      await releaseNotes({ formatCmd, overwrite: true })
      expect(project.read('release-notes/1.1.0.md')).toContain('FORMATTED')
    })

    it('Then provider-release alone reads the file again, even written by hand', async () => {
      project.writeProject({ notes: [{ ...PRODUCT, providerRelease: true }] })
      project.change('feat: add a menu', 'app')
      await release({ yes: true })
      project.repository.write('release-notes/1.1.0.md', '# Title\n\nBy hand')
      await providerRelease()

      expect(posted.map(({ tag, notes }) => [tag, notes])).toEqual([['v1.1.0', expect.stringMatching(/^By hand/)]])
    })

    it('Then the agents preview the notes and their forbidden terms, without writing', async () => {
      project.writeProject({ forbidden: ['menu'] })
      project.change('feat: add a menu', 'app')
      const { notes, forbidden } = await previewReleaseNotes()

      expect(notes).toMatchObject([{ version: '1.1.0', content: expect.stringContaining('Add a menu') }])
      expect(forbidden).toEqual([expect.stringContaining('"menu"')])
      expect(project.list()).toEqual([])
    })

    it('Then refuses a config without releaseNotes', async () => {
      project.writeProject(undefined)
      await expect(releaseNotes()).rejects.toThrow('set releaseNotes')
    })
  })
})
