import { createMockConfig } from '../../../tests/mocks'
import { isVersionPublished } from '../npm-versions'
import { assertVersionsAvailable } from '../published-versions'

vi.mock('../npm-versions', () => ({
  isVersionPublished: vi.fn(),
}))

function pkg(name: string, options = {}) {
  return ({
    name,
    version: '1.0.0',
    newVersion: '1.1.0',
    path: `/repo/${name}`,
    private: false,
    ...options,
  }) as unknown as Parameters<typeof assertVersionsAvailable>[0]['packages'][number]
}

function createConfig(publish = {}) {
  return createMockConfig({
    publish: {
      registries: [
        { name: 'nexus', registry: 'https://nexus.example' },
        { name: 'jfrog', registry: 'https://jfrog.example' },
      ],
      ...publish,
    },
  })
}

describe('Given the versions of a release', () => {
  beforeEach(() => {
    vi.mocked(isVersionPublished).mockReset().mockResolvedValue(false)
  })

  it('When none is published, Then every registry was asked about every version', async () => {
    await assertVersionsAvailable({
      config: createConfig(),
      packages: [
        pkg('a'),
        pkg('b'),
      ],
    })

    expect(isVersionPublished).toHaveBeenCalledTimes(4)
  })

  it('When some are on one registry only, Then fails with all of them and their registry', async () => {
    vi.mocked(isVersionPublished).mockImplementation(({ pkg: { name }, registryTarget }) => Promise.resolve(name !== 'b' && registryTarget.name === 'jfrog'))

    await expect(assertVersionsAvailable({
      config: createConfig(),
      packages: [
        pkg('a'),
        pkg('b'),
        pkg('c'),
      ],
    }))
      .rejects
      .toThrow(/nothing was published:\n- a@1\.1\.0 \(jfrog\)\n- c@1\.1\.0 \(jfrog\)\n/)
  })

  it('When a registry does not tell, Then the release goes on', async () => {
    vi.mocked(isVersionPublished).mockResolvedValue(null)

    await expect(assertVersionsAvailable({
      config: createConfig(),
      packages: [
        pkg('a'),
      ],
    })).resolves.toBeUndefined()
  })

  it('When the existing versions are skipped, or the package is private, Then asks nothing', async () => {
    await assertVersionsAvailable({
      config: createConfig({ skipExistingVersions: true }),
      packages: [
        pkg('a'),
      ],
    })
    await assertVersionsAvailable({
      config: createConfig(),
      packages: [
        pkg('a', { private: true }),
        pkg('b', { newVersion: undefined }),
      ],
    })

    expect(isVersionPublished).not.toHaveBeenCalled()
  })

  it('When a registry does not tell, Then it is not asked again', async () => {
    vi.mocked(isVersionPublished).mockImplementation(({ registryTarget }) => Promise.resolve(registryTarget.name === 'jfrog'
      ? null
      : false))

    await assertVersionsAvailable({
      config: createConfig(),
      packages: Array.from({ length: 40 }, (_, index) => pkg(`p${index}`)),
    })

    const asked = vi.mocked(isVersionPublished).mock.calls.filter(([{ registryTarget }]) => registryTarget.name === 'jfrog')
    // The ones asked at the same time
    expect(asked.length).toBeLessThanOrEqual(8)
  })
})
