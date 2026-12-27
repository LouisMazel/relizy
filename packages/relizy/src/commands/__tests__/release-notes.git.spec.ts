import type { NotesProject } from './release-notes-project'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { release } from '../release'
import { releaseNotes } from '../release-notes'
import { createNotesProject, today } from './release-notes-project'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

// Several releases each, in real repositories
describe('Given the release notes of a release', { timeout: 30_000 }, () => {
  let project: NotesProject
  beforeEach(() => {
    project = createNotesProject()
  })
  afterEach(() => project.remove())

  describe('When the release writes a note', () => {
    it('Then has one entry per change, without scope, hash nor link, in the release commit', async () => {
      project.writeProject(true)
      project.change('feat(app): sign in from the app (#12)\n\nThe page opens on its own.\n\nCloses #12', 'app', 'engine')
      project.change('fix(engine): keep the session', 'engine')
      project.change('chore: clean', 'app')
      await release({ yes: true })

      expect(project.read('release-notes/1.1.0.md')).toBe(`# 1.1.0 - ${today}

## 🚀 Enhancements

- Sign in from the app

  The page opens on its own.

## 🩹 Fixes

- Keep the session
`)
      expect(project.repository.git('show', '--name-only', '--format=', 'HEAD')).toContain('release-notes/1.1.0.md')
      expect(project.repository.git('status', '--porcelain')).toBe('')
    })

    it('Then a breaking change is once, in its section, with its details', async () => {
      project.writeProject({ details: [] })
      project.change('feat!: remove the old menu\n\nUse the new one.', 'app')
      project.change('feat: add a menu\n\nDetails.', 'app')
      await release({ yes: true, type: 'major' })

      const note = project.read('release-notes/2.0.0.md')
      expect(note).toContain('## ⚠️ Breaking Changes\n\n- Remove the old menu\n\n  Use the new one.')
      expect(note.match(/Remove the old menu/g)).toHaveLength(1)
      expect(note).toContain('- Add a menu\n')
      expect(note).not.toContain('Details.')
    })

    it('Then the titles, the scopes, the references and the frontmatter follow the options', async () => {
      project.writeProject({ types: { fix: 'Repaired', feat: 'New' }, scopes: true, references: true, frontmatter: true })
      project.change('feat(app): add a menu (#3)', 'app')
      project.change('fix: repair it', 'app')
      await release({ yes: true })

      const note = project.read('release-notes/1.1.0.md')
      expect(note).toMatch(/^---\nversion: 1\.1\.0\ndate: \d{4}-\d\d-\d\d\nname: root\n---\n\n## Repaired/)
      expect(note).toContain('- **app:** Add a menu ([#3](https://github.com/acme/app/pull/3))')
      expect(note.indexOf('## Repaired')).toBeLessThan(note.indexOf('## New'))
    })

    it.each([
      [false, false],
      [true, true],
    ])('Then dependencies: %s lists the dependency updates: %s', async (dependencies, isListed) => {
      project.writeProject({ dependencies })
      project.change('feat: add a menu', 'app')
      project.change('chore(deps): update vue', 'app')
      project.change('fix(deps): update vite', 'app')
      await release({ yes: true })

      const note = project.read('release-notes/1.1.0.md')
      expect(note.includes('## 📦 Dependencies')).toBe(isListed)
      expect(note.includes('Update vue')).toBe(isListed)
      expect(note.includes('Update vite')).toBe(isListed)
    })

    it('Then a release without change to tell says so', async () => {
      project.writeProject({ types: ['feat'] })
      project.change('fix: repair it', 'app')
      await release({ yes: true })

      expect(project.read('release-notes/1.0.1.md')).toMatch(/^# 1\.0\.1 - \S+\n\n\S/)
    })
  })

  describe('When the release is not a stable one', () => {
    it('Then prereleases have a note, and the stable one tells everything since the last stable', async () => {
      project.writeProject(true)
      project.change('feat: add a menu', 'app')
      await release({ yes: true, type: 'prerelease', preid: 'beta' })
      project.change('fix: repair the tab', 'app')
      await release({ yes: true, type: 'release' })

      expect(project.list()).toEqual(['1.1.0-beta.0.md', '1.1.0.md'])
      expect(project.read('release-notes/1.1.0.md')).toContain('Add a menu')
      expect(project.read('release-notes/1.1.0.md')).toContain('Repair the tab')
    })

    it('Then prereleases: false and a canary write none', async () => {
      project.writeProject({ prereleases: false })
      project.change('feat: add a menu', 'app')
      await release({ yes: true, type: 'prerelease', preid: 'beta' })
      await release({ yes: true, canary: true })

      expect(project.list()).toEqual([])
    })
  })

  describe('When a file of the version is there', () => {
    it('Then it is kept as it is, and committed', async () => {
      project.writeProject(true)
      project.change('feat: add a menu', 'app')
      project.repository.write('release-notes/1.1.0.md', 'By hand,   not formatted')
      await release({ yes: true })

      expect(project.read('release-notes/1.1.0.md')).toBe('By hand,   not formatted')
      expect(project.repository.git('show', '--name-only', '--format=', 'HEAD')).toContain('release-notes/1.1.0.md')
    })
  })

  describe('When the release has no note to write', () => {
    it.each([
      [undefined, {}],
      [true, { releaseNotes: false }],
    ])('Then releaseNotes %j with %j writes none', async (notes, options) => {
      project.writeProject(notes)
      project.change('feat: add a menu', 'app')
      const report = await release({ yes: true, ...options })

      expect(project.list()).toEqual([])
      expect(report.steps.find(step => step.name === 'releaseNotes')?.status).toBe(notes ? 'skipped' : undefined)
    })
  })

  it('When the project is a single package, Then its note is written', async () => {
    project.writeProject(true, { mode: '' })
    project.repository.commit('feat: add a menu', { 'index.js': '' })
    await release({ yes: true })

    expect(project.read('release-notes/1.1.0.md')).toContain('- Add a menu')
  })

  it('When the release fails after the note, Then it is removed, and written by the next run', async () => {
    project.writeProject(true, { extra: `hooks: { 'success:release-notes': () => { if (process.env.RELIZY_TEST_FAIL) throw new Error('stop') } },` })
    project.change('feat: add a menu', 'app')
    vi.stubEnv('RELIZY_TEST_FAIL', '1')
    await expect(release({ yes: true })).rejects.toThrow('stop')
    vi.unstubAllEnvs()
    expect(project.repository.git('status', '--porcelain')).toBe('')

    project.change('feat: add a tab', 'app')
    await release({ yes: true })
    expect(project.read('release-notes/1.1.0.md')).toContain('Add a tab')
  })

  it.each([
    ['docs: explain the menu', []],
    ['refactor(app): split the menu', []],
    ['chore(deps): update vue', []],
    ['refactor(app)!: drop the menu', ['- Drop the menu']],
  ])('When a pull request %j has a fix, Then the fix is told', async (title, breaking) => {
    project.writeProject(true)
    project.repository.git('switch', '--quiet', '-c', 'branch')
    project.change('docs: wip', 'app')
    project.change('fix(app): open the menu', 'app')
    project.change('feat(app): add a tab', 'app')
    project.repository.git('switch', '--quiet', 'main')
    project.repository.git('merge', '--quiet', '--no-ff', 'branch', '-m', 'Merge pull request #7 from acme/branch', '-m', title)
    await release({ yes: true })

    expect(project.read(`release-notes/${project.list()[0]}`).match(/^- .*/gm)).toEqual([...breaking, '- Add a tab', '- Open the menu'])
  })

  it('When changes are reverted, Then only the revert of a released one is told', async () => {
    project.writeProject(true)
    const { git } = project.repository
    const revert = (ref: string) => git('revert', '--no-edit', ref)
    project.change('feat: add a menu', 'app')
    revert('HEAD')
    project.change('feat: add a tab', 'app')
    revert('HEAD')
    revert('HEAD')
    project.repository.commit('feat: add a list (#4)', { 'packages/app/list.js': 'list' })
    project.repository.commit('Revert "feat: add a list (#4)" (#5)\n\nReverts acme/app#4', { 'packages/app/list.js': '' })
    git('switch', '--quiet', '-c', 'branch')
    project.change('feat: add a grid', 'app')
    git('switch', '--quiet', 'main')
    git('merge', '--quiet', '--no-ff', 'branch', '-m', 'Merge pull request #7 from acme/branch', '-m', 'feat: add a grid')
    git('revert', '--no-edit', '-m', '1', 'HEAD')
    const tab = git('log', '--format=%H', '--grep=^feat: add a tab').trim()
    await release({ yes: true })
    expect(project.read('release-notes/1.1.0.md').match(/^- .*/gm)).toEqual(['- Add a tab'])

    revert(tab)
    await release({ yes: true })
    const note = project.read(`release-notes/${project.list().at(-1)}`)
    expect(note.match(/^- .*/gm)).toEqual(['- Revert "add a tab"'])
    expect(note).not.toContain('This reverts')
  })

  it('When a change undone was rebased, merged or squashed, Then it is not told', async () => {
    project.writeProject(true)
    const { git } = project.repository
    const inBranch = (title: string, run: () => void) => {
      git('switch', '--quiet', '-c', 'branch')
      run()
      git('switch', '--quiet', 'main')
      git('merge', '--quiet', '--no-ff', 'branch', '-m', title.split('\n')[0]!, '-m', title.split('\n')[1]!)
      git('branch', '-D', 'branch')
    }
    // The hash of a revert is the one before the rebase
    git('switch', '--quiet', '-c', 'rebased')
    project.change('feat: add a menu', 'app')
    git('revert', '--no-edit', 'HEAD')
    git('switch', '--quiet', 'main')
    project.change('feat: add a tab', 'app')
    git('switch', '--quiet', 'rebased')
    git('rebase', '--quiet', 'main')
    git('switch', '--quiet', 'main')
    git('merge', '--quiet', 'rebased')
    git('branch', '-D', 'rebased')
    git('reflog', 'expire', '--expire=now', '--all')
    git('gc', '--quiet', '--prune=now')
    // Undone in its own pull request
    inBranch('Merge pull request #7 from acme/branch\nfeat: add a grid', () => {
      project.change('feat: add a grid', 'app')
      git('revert', '--no-edit', 'HEAD')
    })
    // Undone by the button of GitHub, squashed
    inBranch('Merge pull request #8 from acme/branch\nfeat: add a list', () => project.repository.commit('feat: add a list', { 'packages/app/list.js': 'list' }))
    git('rm', '--quiet', 'packages/app/list.js')
    git('commit', '--quiet', '-m', 'Revert "feat: add a list" (#9)', '-m', 'Reverts acme/app#8')
    // A part only
    project.repository.commit('feat: add two forms', { 'packages/app/a.js': 'a', 'packages/app/b.js': 'b' })
    const forms = git('rev-parse', 'HEAD').trim()
    git('rm', '--quiet', 'packages/app/a.js')
    git('commit', '--quiet', '-m', 'Revert "feat: add two forms"', '-m', `This reverts commit ${forms}.`)
    await release({ yes: true })

    expect(project.read('release-notes/1.1.0.md').match(/^- .*/gm)).toEqual(['- Add a tab', '- Add two forms', '- Revert "add two forms"'])
  })

  it('When a note is written again from a ref, Then what came after its version is not in it', async () => {
    project.writeProject(true)
    project.change('feat: add a menu', 'app')
    await release({ yes: true })
    project.change('feat: add a tab', 'app')
    await releaseNotes({ from: 'v1.0.0', overwrite: true })

    expect(project.read('release-notes/1.1.0.md').match(/^- .*/gm)).toEqual(['- Add a menu'])
  })

  it('When a merged pull request has several commits, Then it is one entry, with its title', async () => {
    project.writeProject(true)
    project.repository.git('switch', '--quiet', '-c', 'branch')
    project.change('feat: wip', 'app')
    project.change('fix: again', 'engine')
    project.repository.git('switch', '--quiet', 'main')
    project.repository.git('merge', '--quiet', '--no-ff', 'branch', '-m', 'Merge pull request #7 from acme/branch', '-m', 'fix(app): repair the menu')
    await release({ yes: true })

    const note = project.read(`release-notes/${project.list()[0]}`)
    expect(note.match(/^- .*/gm)).toEqual(['- Repair the menu'])
    expect(note).toContain('## 🩹 Fixes')
  })
})
