import { Buffer } from 'node:buffer'
import { referencesCatalogEntries } from '../catalogs'
import { clearGitCache, withGitCache } from '../git-cache'
import { runGitSyncBuffer } from '../git-exec'

vi.mock('../git-exec', async importActual => ({
  ...(await importActual<typeof import('../git-exec')>()),
  runGitSyncBuffer: vi.fn(),
}))

const mockRun = vi.mocked(runGitSyncBuffer)
const packageJson = JSON.stringify({
  name: 'ui',
  dependencies: { vue: 'catalog:' },
})

function mockFile(content: string | undefined) {
  mockRun.mockReturnValue(Buffer.from(content === undefined
    ? 'abc1234:packages/ui/package.json missing\n'
    : `0123abc blob ${Buffer.byteLength(content)}\n${content}\n`))
}

function references({ hash = 'abc1234', packageRelativePath = 'packages/ui', cwd = '/repo' } = {}) {
  return referencesCatalogEntries({
    hash,
    packageRelativePath,
    entries: new Set(['default:vue']),
    cwd,
  })
}

describe('Given referencesCatalogEntries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFile(packageJson)
  })

  describe('When the same package.json is read several times', () => {
    it('Then git runs once inside withGitCache', () => {
      expect(withGitCache(() => [
        references(),
        references(),
      ])).toEqual([true, true])
      expect(mockRun).toHaveBeenCalledTimes(1)
    })

    it('Then git runs each time outside withGitCache', () => {
      expect([
        references(),
        references(),
      ]).toEqual([true, true])
      expect(mockRun).toHaveBeenCalledTimes(2)
    })
  })

  describe('When the commit, the package or the repository differs', () => {
    it('Then each file is read', () => {
      withGitCache(() => {
        references()
        references({ hash: 'def5678' })
        references({ packageRelativePath: 'packages/app' })
        references({ cwd: '/other' })
      })

      expect(mockRun).toHaveBeenCalledTimes(4)
    })
  })

  describe('When a missing file is fetched, then the cache is cleared', () => {
    it('Then the file is read again', () => {
      withGitCache(() => {
        mockFile(undefined)
        expect([
          references(),
          references(),
        ]).toEqual([false, false])
        expect(mockRun).toHaveBeenCalledTimes(1)

        mockFile(packageJson)
        clearGitCache()
        expect(references()).toBe(true)
      })
    })
  })
})
