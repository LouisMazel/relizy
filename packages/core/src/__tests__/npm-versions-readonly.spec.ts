import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execPromise } from '@maz-ui/node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mapWithConcurrency } from '../concurrency'
import { isVersionPublished } from '../npm-versions'

vi.mock('@maz-ui/node', async importActual => ({
  ...await importActual<typeof import('@maz-ui/node')>(),
  execPromise: vi.fn(),
}))

const PRIVATE = { registry: 'https://npm.acme.dev/repo/', token: 'secret' }

describe('Given a check of a published version', () => {
  let cwd: string
  let pkg: { name: string, path: string }
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    cwd = mkdtempSync(join(tmpdir(), 'relizy-readonly-'))
    pkg = {
      name: '@acme/a',
      path: join(cwd, 'packages/a'),
    }
    mkdirSync(pkg.path, { recursive: true })
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'root', packageManager: 'pnpm@12.0.0' }))
    fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(execPromise).mockResolvedValue({ stdout: '"1.0.0"', stderr: '' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    rmSync(cwd, { recursive: true, force: true })
  })

  const check = (options: object = {}) => isVersionPublished({
    packageManager: 'pnpm',
    pkg,
    version: '1.0.0',
    cwd,
    registryTarget: PRIVATE,
    ...options,
  })

  it('When a token is injected, Then the .npmrc of the project is never written, and the command reads the same auth', async () => {
    const content = '//npm.acme.dev/repo/:_authToken=previous-token\ncafile=./certs/ca.pem\nstrict-ssl=false\n'
    writeFileSync(join(cwd, '.npmrc'), content)
    const { mtimeMs } = statSync(join(cwd, '.npmrc'))
    let seen = ''
    let directory = ''
    vi.mocked(execPromise).mockImplementation((_command, options) => {
      directory = options!.cwd as string
      seen = readFileSync(join(directory, '.npmrc'), 'utf8')
      expect(statSync(join(directory, '.npmrc')).mode & 0o777).toBe(0o600)
      expect(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).packageManager).toBe('pnpm@12.0.0')
      expect(readFileSync(join(cwd, '.npmrc'), 'utf8')).toBe(content)
      return Promise.resolve({ stdout: '"1.0.0"', stderr: '' })
    })

    expect(await check()).toBe(true)
    expect(seen).toContain('//npm.acme.dev/repo/:_authToken=secret')
    expect(seen).not.toContain('previous-token')
    expect(seen).toContain('@acme:registry=https://npm.acme.dev/repo/')
    expect(seen).toContain(`cafile=${join(cwd, 'certs/ca.pem')}`)
    expect(seen).toContain('strict-ssl=false')
    expect(statSync(join(cwd, '.npmrc')).mtimeMs).toBe(mtimeMs)
    expect(existsSync(directory)).toBe(false)
  })

  it('When the command fails, Then the temporary directory is removed', async () => {
    let directory = ''
    vi.mocked(execPromise).mockImplementation((_command, options) => {
      directory = options!.cwd as string
      return Promise.reject(new Error('E404'))
    })

    expect(await check()).toBe(false)
    expect(directory).not.toBe('')
    expect(existsSync(directory)).toBe(false)
    expect(existsSync(join(cwd, '.npmrc'))).toBe(false)
  })

  it('When nothing is to inject, Then the command runs in the package', async () => {
    await check({
      pkg: { name: 'a', path: pkg.path },
      registryTarget: {},
    })
    expect(vi.mocked(execPromise).mock.calls[0]![1]!.cwd).toBe(pkg.path)
  })

  it('When several run, Then they overlap, within the limit', async () => {
    let running = 0
    let most = 0
    vi.mocked(execPromise).mockImplementation(async () => {
      running++
      most = Math.max(most, running)
      await new Promise(resolve => setTimeout(resolve, 10))
      running--
      return { stdout: '"1.0.0"', stderr: '' }
    })
    await mapWithConcurrency(Array.from({ length: 10 }), 4, () => check())

    expect(most).toBe(4)
  })

  describe('When HTTP is preferred', () => {
    const respond = (response: object) => fetchMock.mockResolvedValue(response)
    const found = {
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        versions: { '1.0.0': {} },
      }),
    }

    it.each([
      ['1.0.0', true],
      ['2.0.0', false],
    ])('Then a package found answers for %s: %s', async (version, expected) => {
      respond(found)

      expect(await check({ preferHttp: true, version })).toBe(expected)
      expect(execPromise).not.toHaveBeenCalled()
      expect(fetchMock.mock.calls[0]![0]).toBe('https://npm.acme.dev/repo/@acme%2Fa')
      expect(fetchMock.mock.calls[0]![1].headers.authorization).toBe('Bearer secret')
    })

    it.each([404, 401, 500])('Then %s is left to the view command: a private package is a 404 without token', async (status) => {
      respond({ ok: false, status })

      expect(await check({ preferHttp: true })).toBe(true)
      expect(execPromise).toHaveBeenCalledTimes(1)
    })

    it('Then a scoped package without registry is left to the view command: it can be in the npm configuration', async () => {
      respond(found)
      await check({ preferHttp: true, registryTarget: {} })

      expect(fetchMock).not.toHaveBeenCalled()
      expect(execPromise).toHaveBeenCalledTimes(1)
    })
  })

  it('When HTTP is not preferred, Then the view command comes first', async () => {
    await check()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
