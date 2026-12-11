import type { GitRepository } from '../../../../../tests/git-repository'
import type { ReleaseOptions } from '../../types'
import { rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createGitRepository } from '../../../../../tests/git-repository'
import { release } from '../release'

const TRAILER = 'Co-authored-by: relizy[bot] <noreply@relizy.dev>'

describe('Given the release commit', () => {
  let repository: GitRepository
  const cwd = process.cwd()

  beforeEach(() => {
    repository = createGitRepository('relizy-co-author-')
    repository.write('package.json', `${JSON.stringify({ name: 'app', version: '1.0.0', private: true }, null, 2)}\n`)
    repository.commit('chore: init')
    repository.git('tag', 'v1.0.0')
    process.chdir(repository.cwd)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    process.chdir(cwd)
    repository.remove()
  })

  async function releaseWith({ coAuthor, templates = {}, run = {} }: { coAuthor?: unknown, templates?: object, run?: ReleaseOptions } = {}) {
    repository.commit('feat: something', {
      'relizy.config.mjs': `export default ${JSON.stringify({
        logLevel: 'silent',
        safetyCheck: false,
        templates,
        coAuthor,
        release: {
          push: false,
          publish: false,
          providerRelease: false,
          social: false,
          prComment: false,
        },
      })}\n`,
    })
    await release({ yes: true, ...run })
    return repository.git('log', '-1', '--format=%B')
  }

  it('Then credits relizy as a co-author git reads, the author unchanged', async () => {
    expect(await releaseWith()).toBe(`chore(release): bump version to 1.1.0\n\n${TRAILER}`)
    expect(repository.git('log', '-1', '--format=%(trailers:key=Co-authored-by,valueonly)')).toBe('relizy[bot] <noreply@relizy.dev>')
    expect(repository.git('log', '-1', '--format=%an')).toBe('Relizy')
  })

  it('Then keeps the body of the template above the trailer', async () => {
    expect(await releaseWith({
      templates: { commitBody: 'Released {{newVersion}}' },
    }))
      .toBe(`chore(release): bump version to 1.1.0\n\nReleased 1.1.0\n\n${TRAILER}`)
  })

  it('When the body ends with trailers, Then git still reads all of them', async () => {
    await releaseWith({
      templates: { commitBody: 'Text\n\nSigned-off-by: A <a@b.c>' },
    })

    expect(repository.git('log', '-1', '--format=%(trailers)')).toBe(`Signed-off-by: A <a@b.c>\n${TRAILER}`)
  })

  it('When the body already credits relizy, Then credits it once', async () => {
    expect(await releaseWith({
      templates: { commitBody: TRAILER },
    })).toBe(`chore(release): bump version to 1.1.0\n\n${TRAILER}`)
  })

  it('When coAuthor is an identity, Then credits it instead of relizy', async () => {
    expect(await releaseWith({
      coAuthor: { name: 'app[bot]', email: 'bot@app.dev' },
    }))
      .toBe('chore(release): bump version to 1.1.0\n\nCo-authored-by: app[bot] <bot@app.dev>')
  })

  it('When an application gives its identity in the overrides, Then it replaces the one of the config', async () => {
    expect(await releaseWith({
      run: {
        overrides: {
          coAuthor: { name: 'app[bot]', email: 'bot@app.dev' },
        },
      },
    }))
      .toBe('chore(release): bump version to 1.1.0\n\nCo-authored-by: app[bot] <bot@app.dev>')
  })

  it.each([
    { name: 'app' },
    { name: 'app', email: 'a@b.c\nFixes: #1' },
    { name: '', email: 'a@b.c' },
    'relizy',
  ])('When coAuthor is %j, Then the release fails before any commit', async (coAuthor) => {
    await expect(releaseWith({
      coAuthor,
    })).rejects.toThrow('coAuthor must be true, false or { name')
  })

  it('When coAuthor is false, Then leaves the commit as is', async () => {
    expect(await releaseWith({
      coAuthor: false,
    })).toBe('chore(release): bump version to 1.1.0')
  })

  it('When the git config makes relizy the author, Then adds no co-author', async () => {
    repository.git('config', 'user.name', 'relizy[bot]')

    expect(await releaseWith()).toBe('chore(release): bump version to 1.1.0')
  })

  it('When relizy is the author, Then adds no co-author', async () => {
    vi.stubEnv('GIT_AUTHOR_NAME', 'relizy[bot]')
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'noreply@relizy.dev')

    expect(await releaseWith()).toBe('chore(release): bump version to 1.1.0')
  })

  it('When the push is rejected and recovered, Then credits relizy in the merge commit too', async () => {
    const remote = `${repository.cwd}-remote`
    const other = `${repository.cwd}-other`
    onTestFinished(() => [remote, other].forEach(path => rmSync(path, { recursive: true, force: true })))
    repository.git('init', '--quiet', '--bare', '--initial-branch=main', remote)
    repository.git('remote', 'add', 'origin', remote)
    repository.commit('feat: something', {
      'relizy.config.mjs': `import { execSync } from 'node:child_process'
export default {
  logLevel: 'silent',
  safetyCheck: false,
  release: { publish: false, providerRelease: false, social: false, prComment: false },
  hooks: { 'before:push': () => { execSync('git clone -q ${remote} ${other} && cd ${other} && git -c user.name=U -c user.email=u@u.u -c commit.gpgsign=false commit -q --allow-empty -m "feat: meanwhile" && git push -q') } },
}\n`,
    })
    repository.git('push', '--quiet', '-u', 'origin', 'main')

    await release({ yes: true })

    expect(repository.git('--git-dir', remote, 'log', '-1', '--format=%s', 'main')).toContain('Merge remote-tracking branch')
    expect(repository.git('--git-dir', remote, 'log', '-1', '--format=%(trailers)', 'main')).toBe(TRAILER)
  })
})
