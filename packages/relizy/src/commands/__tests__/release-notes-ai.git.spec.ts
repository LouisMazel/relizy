import type { AIGenerateRequest } from '../../core/ai/provider'
import type { NotesProject } from './release-notes-project'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { release } from '../release'
import { releaseNotes } from '../release-notes'
import { createNotesProject, PRODUCT } from './release-notes-project'

// The setup file mocks execPromise: these tests run the real git commands against a temporary repository
vi.mock('@maz-ui/node', importActual => importActual())

const { ai } = vi.hoisted(() => ({
  ai: {
    requests: [] as AIGenerateRequest[],
    safetyCheck: vi.fn(),
    write: (_id: string, _request: AIGenerateRequest): string => '',
    /** The changes told by another one: `{ 2: 1 }` */
    same: {} as Record<string, number | string>,
  },
}))
vi.mock('../../core/ai/registry', () => ({
  getAIProvider: () => ({
    name: 'fake',
    safetyCheck: ai.safetyCheck,
    generate: (_config: unknown, request: AIGenerateRequest) => {
      ai.requests.push(request)
      return Promise.resolve({
        text: [
          ...request.prompt.matchAll(/<change id="(\d+)"/g),
        ].map(([, id]) => ai.same[id!]
          ? `<change id="${id}" same="${ai.same[id!]}"/>`
          : `<change id="${id}">${ai.write(id!, request)}</change>`).join(''),
      })
    },
  }),
}))

const NOTE = 'release-notes/1.1.0.md'
const ENABLED = 'ai: { releaseNotes: { enabled: true } },'

// Several releases each, in real repositories
describe('Given release notes written by the AI', { timeout: 30_000 }, () => {
  let project: NotesProject

  beforeEach(() => {
    ai.requests.length = 0
    ai.safetyCheck.mockReset()
    ai.same = {}
    ai.write = () => '<summary>Written by the AI.</summary><point>A detail.</point>'
    project = createNotesProject()
  })
  afterEach(() => project.remove())

  it('When the release writes a note, Then one call writes each change once, the points only for the types with details', async () => {
    project.writeProject({ notes: [PRODUCT], dependencies: true }, { mode: 'independent', extra: 'ai: { includeDiff: true, releaseNotes: { enabled: true } },' })
    project.change('feat: share a folder', 'app', 'engine')
    project.change('fix: faster start', 'engine')
    project.change('chore(deps): update vue', 'app')
    project.change('feat: new home page', 'site')
    await release({ yes: true })

    expect(ai.requests).toHaveLength(1)
    const { prompt } = ai.requests[0]!
    expect(prompt.match(/^<change id=/gm)).toHaveLength(2)
    expect(prompt).toContain('points="none"')
    // The code of every package of the note, and only them
    expect(prompt).toContain('packages/app/')
    expect(prompt).toContain('packages/engine/')
    expect(prompt).not.toContain('home page')
    const note = project.read(NOTE)
    expect(note.match(/Written by the AI/g)).toHaveLength(2)
    expect(note.match(/A detail/g)).toHaveLength(1)
    expect(note).toContain('Update vue')
  })

  it('When the AI leaves a change out, Then it is not in the note', async () => {
    ai.write = id => id === '1' ? '' : '<summary>Told.</summary>'
    project.writeProject(true, { extra: ENABLED })
    project.change('feat: internal thing', 'app')
    project.change('feat: add a menu', 'app')
    await release({ yes: true })

    const note = project.read(NOTE)
    expect(note.match(/^- /gm)).toHaveLength(1)
    expect(note).toContain('- Told')
  })

  describe('When the AI tells a commit with another one', () => {
    // The oldest first: 1 to 3 are features, 4 a fix, 5 breaking
    const write = async (same: Record<string, number | string>, { text = (id: string) => `<summary>Told ${id}.</summary>`, again = '' } = {}) => {
      ai.same = same
      ai.write = (id) => {
        const isAgain = ai.requests.length > 1
        // What it answers at the second try
        return isAgain
          ? again
          : text(id)
      }
      project.writeProject(true, { extra: ENABLED })
      project.change('feat: translate the errors', 'app')
      project.change('feat: translate the journal', 'app')
      project.change('feat: translate the runs', 'app')
      project.change('fix: translate the dates', 'app')
      project.change('feat!: drop the old texts', 'app')
      await release({ yes: true })
      return project.read(`release-notes/${project.list()[0]}`).match(/^- .*/gm)
    }

    // Sent in the order of the note: the breaking one is 1, the features 2 to 4, the fix 5
    it('Then only one of them is in the note', async () => {
      expect(await write({ 3: 2, 4: 3 })).toEqual(['- Told 1', '- Told 2', '- Told 5'])
      const { prompt } = ai.requests[0]!
      expect(prompt.match(/<change [^>]*commit="true"/g)).toHaveLength(4)
      expect(prompt).toMatch(/<change id="1"[^>]*breaking="true"(?![^>]*commit=)/)
    })

    it.each([
      ['one that is not there', { 3: 9 }, ['- Told 1', '- Told 2', '- Translate the journal', '- Told 4', '- Told 5']],
      ['no number', { 3: '#2' }, ['- Told 1', '- Told 2', '- Translate the journal', '- Told 4', '- Told 5']],
      ['itself', { 3: 3 }, ['- Told 1', '- Told 2', '- Translate the journal', '- Told 4', '- Told 5']],
      ['each other', { 2: 3, 3: 2 }, ['- Told 1', '- Translate the errors', '- Translate the journal', '- Told 4', '- Told 5']],
      ['a fix, for a feature,', { 2: 5 }, ['- Told 1', '- Translate the errors', '- Told 3', '- Told 4', '- Told 5']],
      ['a breaking change', { 2: 1 }, ['- Told 1', '- Translate the errors', '- Told 3', '- Told 4', '- Told 5']],
      ['and a breaking one too', { 1: 2 }, ['- Drop the old texts', '- Told 2', '- Told 3', '- Told 4', '- Told 5']],
    ])('Then %s is no reason to lose it', async (_, same, expected) => {
      expect(await write(same)).toEqual(expected)
    })

    it('Then a wrong answer has a second try before the text of the author', async () => {
      expect(await write({ 3: 5 }, { again: '<summary>Told again.</summary>' })).toEqual(['- Told 1', '- Told 2', '- Told again', '- Told 4', '- Told 5'])
      expect(ai.requests).toHaveLength(2)
      expect(ai.requests[1]!.prompt.match(/^<change id=/gm)).toHaveLength(1)
      expect(ai.requests[1]!.prompt).toContain('second try')
      expect(ai.requests[1]!.prompt).not.toContain('forbids')
    })

    it('Then a feature tells its repair', async () => {
      expect(await write({ 5: 2 })).toEqual(['- Told 1', '- Told 2', '- Told 3', '- Told 4'])
    })

    it('Then a change left out tells no other one', async () => {
      expect(await write({ 3: 2 }, { text: id => id === '2' ? '' : `<summary>Told ${id}.</summary>` })).toEqual(['- Told 1', '- Translate the journal', '- Told 4', '- Told 5'])
    })

    it('Then the one that tells it is never left out by the second try', async () => {
      ai.same = { 2: 1 }
      ai.write = () => {
        ai.same = {}
        return ai.requests.length > 1
          ? ''
          : '<summary>The codename opens.</summary>'
      }
      project.writeProject({ forbidden: ['codename'] }, { extra: ENABLED })
      project.change('feat: translate the errors', 'app')
      project.change('feat: translate the journal', 'app')

      await expect(release({ yes: true })).rejects.toThrow('"codename"')
    })

    it('Then a pull request is never one of them', async () => {
      ai.same = { 2: 1 }
      ai.write = id => ai.requests.length > 1
        ? '<summary>Told apart.</summary>'
        : `<summary>Told ${id}.</summary>`
      project.writeProject(true, { extra: ENABLED })
      project.change('feat: translate the errors', 'app')
      project.change('feat: translate the journal (#12)', 'app')
      await release({ yes: true })

      expect(project.read(NOTE).match(/^- .*/gm)).toEqual(['- Told 1', '- Told apart'])
    })
  })

  it.each([
    ['writes it well the second time', true],
    ['writes it again', false],
  ])('When the AI writes a forbidden term and %s, Then succeeds: %s', async (_, isFixed) => {
    ai.write = () => ai.requests.length > 1 && isFixed
      ? '<summary>All good.</summary>'
      : '<summary>The codename opens.</summary>'
    project.writeProject({ forbidden: ['codename'] }, { extra: ENABLED })
    project.change('feat: add a menu', 'app')

    if (isFixed) {
      await release({ yes: true })
      expect(project.read(NOTE)).toContain('- All good')
    }
    else {
      await expect(release({ yes: true })).rejects.toThrow('"codename"')
      expect(project.list()).toEqual([])
    }
    expect(ai.requests).toHaveLength(2)
    expect(ai.requests[0]!.systemPrompt).toContain('`codename`')
    expect(ai.requests[1]!.prompt).toContain('forbids: "codename"')
    expect(ai.requests[1]!.prompt).toContain('1: The codename opens')
    expect(ai.requests[1]!.prompt).not.toContain('commit="true"')
  })

  it('When a breaking change has a type without section, Then each text stays on its change', async () => {
    ai.write = (id, { prompt }) => {
      const change = prompt.split('<change id=').find(part => part.startsWith(`"${id}"`))!
      return `<summary>Text of ${/<title>(.*?)<\/title>/.exec(change)![1]}.</summary>`
    }
    project.writeProject(true, { extra: `${ENABLED} types: { build: true },` })
    project.change('build!: drop node 18', 'app')
    project.change('feat: add a menu', 'app')
    await release({ yes: true })

    expect(project.read('release-notes/2.0.0.md').match(/^- .*/gm)).toEqual(['- Text of drop node 18', '- Text of add a menu'])
  })

  it('When the only change has no usable text, Then it has a second try', async () => {
    ai.write = () => ai.requests.length > 1
      ? '<summary>Told.</summary>'
      : `<summary>${'long '.repeat(200)}</summary>`
    project.writeProject(true, { extra: ENABLED })
    project.change('feat: add a menu', 'app')
    await release({ yes: true })

    expect(project.read(NOTE)).toContain('- Told')
    expect(ai.requests).toHaveLength(2)
  })

  it('When the AI only sums up a breaking change, Then how to migrate stays', async () => {
    ai.write = () => '<summary>Node 18 is no longer supported.</summary>'
    project.writeProject(true, { extra: ENABLED })
    project.change('feat!: drop node 18\n\nBREAKING CHANGE: install node 20', 'app')
    await release({ yes: true })

    const note = project.read('release-notes/2.0.0.md')
    expect(note).toContain('- Node 18 is no longer supported')
    expect(note).toContain('install node 20')
  })

  it('When the prompt is replaced, Then the output format and the forbidden terms stay in it', async () => {
    project.writeProject({ forbidden: ['codename'] }, { extra: 'ai: { releaseNotes: { enabled: true }, systemPromptOverrides: { releaseNotes: "MY PROMPT" } },' })
    project.change('feat: add a menu', 'app')
    await release({ yes: true })

    const { systemPrompt } = ai.requests[0]!
    expect(systemPrompt).toMatch(/^MY PROMPT/)
    expect(systemPrompt).toContain('codename')
    expect(systemPrompt).toContain('Output one <change> element per change')
  })

  it.each([
    ['release --ai', () => release({ yes: true, ai: true }), '', 0],
    ['release --no-ai', () => release({ yes: true, ai: false }), ENABLED, 0],
    ['release-notes --ai', async () => {
      await release({ yes: true, ai: false })
      await releaseNotes({ ai: true, from: 'v1.0.0', overwrite: true })
    }, '', 1],
    ['release-notes --no-ai', () => releaseNotes({ ai: false }), ENABLED, 0],
    ['a dry run', () => release({ yes: true, dryRun: true }), ENABLED, 0],
  ])('When it is %s, Then the AI is called as asked', async (_, run, extra, calls) => {
    project.writeProject(true, { extra })
    project.change('feat: add a menu', 'app')
    await run()

    expect(ai.requests).toHaveLength(calls)
  })

  it('When a file is already written, Then the AI is not called', async () => {
    project.writeProject(true, { extra: ENABLED })
    project.change('feat: add a menu', 'app')
    project.repository.write(NOTE, 'By hand')
    await release({ yes: true })

    expect(ai.requests).toHaveLength(0)
    expect(project.read(NOTE)).toBe('By hand')
  })

  it('When the command runs alone, Then the provider is only checked to write a note', async () => {
    project.writeProject(true, { extra: `${ENABLED} safetyCheck: true,` })
    project.change('feat: add a menu', 'app')
    await release({ yes: true, ai: false, safetyCheck: false })
    ai.safetyCheck.mockRejectedValue(new Error('no credential'))

    expect((await releaseNotes()).notes).toMatchObject([{ kept: true }])
    const note = project.read(NOTE)
    await expect(releaseNotes({ overwrite: true })).rejects.toThrow('no credential')
    expect(project.read(NOTE)).toBe(note)
    expect(ai.requests).toHaveLength(0)
  })

  it.each([
    ['raw', true],
    ['fail', false],
  ])('When the AI fails with fallback %s, Then the note is written: %s', async (fallback, isWritten) => {
    ai.write = () => {
      throw new Error('quota')
    }
    project.writeProject(true, { extra: `ai: { fallback: '${fallback}', releaseNotes: { enabled: true } },` })
    project.change('feat: add a menu', 'app')

    if (isWritten) {
      await release({ yes: true })
      expect(project.read(NOTE)).toContain('- Add a menu')
    }
    else {
      await expect(release({ yes: true })).rejects.toThrow('quota')
      expect(project.repository.git('status', '--porcelain')).toBe('')
    }
  })

  it('When only the second try fails, Then the first texts stay and the term stops the release', async () => {
    ai.write = () => {
      if (ai.requests.length > 1) {
        throw new Error('quota')
      }
      return '<summary>The codename opens.</summary>'
    }
    project.writeProject({ forbidden: ['codename'] }, { extra: ENABLED })
    project.change('feat: add a menu', 'app')

    await expect(release({ yes: true })).rejects.toThrow('"codename"')
  })
})
