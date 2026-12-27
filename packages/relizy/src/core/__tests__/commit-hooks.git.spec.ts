import type { GitRepository } from '../../../../../tests/git-repository'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { logger } from '@maz-ui/node'
import { createGitRepository } from '../../../../../tests/git-repository'
import { loadRelizyConfig } from '../config'
import { createCommitAndTags } from '../git'

vi.mock('@maz-ui/node', importActual => importActual())

describe('Given a release commit and the git hooks of the project', () => {
  let repository: GitRepository
  const onHooksSkipped = vi.fn()

  const path = (file: string) => join(repository.cwd, file)
  const setHook = (name: string, script: string) => writeFileSync(path(`.git/hooks/${name}`), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  const commit = async (options: { noVerify?: boolean, onHooksSkipped?: () => void } = {}) => createCommitAndTags({
    config: await loadRelizyConfig({
      overrides: { cwd: repository.cwd, logLevel: 'silent' } as any,
    }),
    noVerify: false,
    bumpedPackages: [],
    newVersion: '1.1.0',
    onHooksSkipped,
    ...options,
  })

  beforeEach(() => {
    onHooksSkipped.mockReset()
    repository = createGitRepository('relizy-commit-hooks-')
    repository.writeJson('.', { name: 'app', version: '1.0.0' })
    writeFileSync(path('relizy.config.mjs'), 'export default { coAuthor: false }\n')
    repository.commit('chore: init')
    repository.writeJson('.', { name: 'app', version: '1.1.0' })
    writeFileSync(path('CHANGELOG.md'), '# 1.1.0\n')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    repository.remove()
  })

  it.each(['pre-commit', 'commit-msg'])('Then makes it without the hooks when %s refuses it, and tells what the hook said', async (name) => {
    setHook(name, 'echo "87:35 error Alternative text" >&2; exit 1')
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    expect(await commit()).toEqual(['v1.1.0'])

    expect(onHooksSkipped).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^A git hook refused the release commit[\s\S]*release\.noVerify[\s\S]*87:35 error Alternative text$/))
    expect(repository.git('show', 'HEAD:CHANGELOG.md')).toBe('# 1.1.0')
    expect(repository.git('status', '--porcelain')).toBe('')
  })

  it('Then commits the files of relizy when the hook changed, unstaged or added some before it failed', async () => {
    setHook('pre-commit', 'echo broken > CHANGELOG.md; git add CHANGELOG.md; git rm -q --cached package.json; echo x > added.txt; git add added.txt; exit 1')
    vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await commit()

    expect(readFileSync(path('CHANGELOG.md'), 'utf8')).toBe('# 1.1.0\n')
    expect(JSON.parse(repository.git('show', 'HEAD:package.json'))).toMatchObject({ version: '1.1.0' })
    expect(repository.git('ls-tree', '--name-only', 'HEAD')).not.toContain('added.txt')
    expect(repository.git('status', '--porcelain')).toBe('?? added.txt')
  })

  it('Then keeps the uncommitted files that are not of the release', async () => {
    writeFileSync(path('mine.txt'), 'mine')
    writeFileSync(path('relizy.config.mjs'), 'export default { coAuthor: false } // mine\n')
    setHook('pre-commit', 'exit 1')
    vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await commit()

    expect(readFileSync(path('mine.txt'), 'utf8')).toBe('mine')
    expect(readFileSync(path('relizy.config.mjs'), 'utf8')).toContain('// mine')
  })

  it('Then keeps the unstaged lines of a file the user staged in part', async () => {
    writeFileSync(path('mine.txt'), 'staged\n')
    repository.git('add', 'mine.txt')
    writeFileSync(path('mine.txt'), 'staged\nunstaged\n')
    setHook('pre-commit', 'exit 1')
    vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await commit()

    expect(readFileSync(path('mine.txt'), 'utf8')).toBe('staged\nunstaged\n')
  })

  it('Then hides the secrets the hook printed', async () => {
    setHook('pre-commit', 'echo "found ghp_abcdefghijklmnopqrstuvwxyz0123456789" >&2; exit 1')
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await commit()

    expect(warn.mock.calls.flat().join()).toContain('found ')
    expect(warn.mock.calls.flat().join()).not.toContain('ghp_abcdef')
  })

  it('Then works from a directory of the repository, with a hooks directory of its own', async () => {
    mkdirSync(path('sub/hooks'), { recursive: true })
    repository.writeJson('sub', { name: 'app', version: '1.1.0' })
    writeFileSync(path('sub/relizy.config.mjs'), 'export default { coAuthor: false }\n')
    writeFileSync(path('sub/hooks/pre-commit'), '#!/bin/sh\necho broken > sub/package.json; exit 1\n', { mode: 0o755 })
    repository.git('config', 'core.hooksPath', path('sub/hooks'))
    repository.git('add', 'sub/package.json')
    vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await createCommitAndTags({
      config: await loadRelizyConfig({
        overrides: {
          cwd: path('sub'),
          logLevel: 'silent',
        } as any,
      }),
      noVerify: false,
      bumpedPackages: [],
      newVersion: '1.1.0',
      onHooksSkipped,
    })

    expect(onHooksSkipped).toHaveBeenCalledOnce()
    expect(JSON.parse(readFileSync(path('sub/package.json'), 'utf8'))).toMatchObject({ version: '1.1.0' })
  })

  it('Then runs the hooks when they accept it', async () => {
    setHook('pre-commit', 'touch ran')

    await commit()

    expect(existsSync(path('ran'))).toBe(true)
    expect(onHooksSkipped).not.toHaveBeenCalled()
  })

  it('Then fails when nothing is published', async () => {
    setHook('pre-commit', 'echo refused >&2; exit 1')

    await expect(commit({ onHooksSkipped: undefined })).rejects.toThrow('refused')

    expect(repository.git('tag')).toBe('')
  })

  it('Then fails with the first error when the hooks are not the cause', async () => {
    repository.git('config', 'commit.gpgsign', 'true')
    repository.git('config', 'gpg.program', '/nonexistent/gpg')

    await expect(commit()).rejects.toThrow(/gpg/)

    expect(onHooksSkipped).not.toHaveBeenCalled()
  })
})
