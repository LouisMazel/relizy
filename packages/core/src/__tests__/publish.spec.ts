import process from 'node:process'
import { execPromise } from '@maz-ui/node'
import { getAuthCommand, getPublishCommand, getPublishTag, isOtpError, isPaymentRequiredError, publishToRegistry, publishToRegistryWithResult } from '../publish'
import { withRegistryNpmrc } from '../registry'
import { TrustedPublisherError } from '../stage-publish'

vi.mock('@maz-ui/node', async importActual => ({
  ...await importActual<typeof import('@maz-ui/node')>(),
  execPromise: vi.fn(),
}))

vi.mock('../registry', async importActual => ({
  ...await importActual<typeof import('../registry')>(),
  withRegistryNpmrc: vi.fn(({ fn }: { fn: () => Promise<unknown> }) => fn()),
}))

vi.mock('../package-manager', async importActual => ({
  ...await importActual<typeof import('../package-manager')>(),
  isYarnBerry: vi.fn(() => false),
}))

const registryTarget = { name: 'default', registry: 'https://registry.npmjs.org/', access: 'public' as const }

describe('Given getPublishTag function', () => {
  it('Then returns the given tag', () => {
    expect(getPublishTag('1.0.0', 'stable')).toBe('stable')
    expect(getPublishTag('1.0.0-beta.1', 'canary')).toBe('canary')
  })

  it('Then returns latest for a stable version and next for a prerelease', () => {
    expect(getPublishTag('1.0.0')).toBe('latest')
    expect(getPublishTag('1.0.0-beta.1')).toBe('next')
  })
})

describe('Given getAuthCommand function', () => {
  it('Then asks who the user is on the registry', () => {
    expect(getAuthCommand({ packageManager: 'npm', cwd: '/project', registryTarget })).toBe('npm whoami --registry https://registry.npmjs.org/')
  })

  it('Then gives the one-time password, the given one first', () => {
    expect(getAuthCommand({
      packageManager: 'pnpm',
      cwd: '/project',
      registryTarget: { ...registryTarget, otp: '111111' },
    })).toContain('--otp 111111')
    expect(getAuthCommand({
      packageManager: 'pnpm',
      cwd: '/project',
      otp: '222222',
      registryTarget: { ...registryTarget, otp: '111111' },
    })).toContain('--otp 222222')
  })
})

describe('Given getPublishCommand function', () => {
  const options = {
    tag: 'latest',
    registryTarget,
    dryRun: false,
    cwd: '/project',
  }

  it.each([
    ['npm', 'npm publish --tag latest --registry https://registry.npmjs.org/ --access public --yes'],
    ['pnpm', 'pnpm publish --tag latest --registry https://registry.npmjs.org/ --access public --no-git-checks'],
    ['yarn', 'yarn publish --tag latest --registry https://registry.npmjs.org/ --access public --non-interactive'],
    ['bun', 'bun publish --tag latest --registry https://registry.npmjs.org/ --access public'],
  ] as const)('Then builds the %s command', (packageManager, command) => {
    expect(getPublishCommand({ ...options, packageManager })).toBe(command)
  })

  it('Then adds the extra arguments, the one-time password and the dry run', () => {
    expect(getPublishCommand({
      ...options,
      packageManager: 'npm',
      otp: '123456',
      dryRun: true,
      extraArgs: ['--provenance'],
    }))
      .toBe('npm publish --tag latest --registry https://registry.npmjs.org/ --otp 123456 --access public --yes --provenance --dry-run')
  })

  it.each([
    ['npm', false, 'npm publish --tag next --registry https://npm.example.com/ --otp 654321 --access restricted --yes --provenance --dry-run'],
    ['pnpm', false, 'pnpm publish --tag next --registry https://npm.example.com/ --otp 654321 --access restricted --no-git-checks --provenance --dry-run'],
    ['yarn', false, 'yarn publish --tag next --registry https://npm.example.com/ --otp 654321 --access restricted --non-interactive --provenance --dry-run'],
    ['yarn', true, 'yarn npm publish --tag next --registry https://npm.example.com/ --otp 654321 --access restricted --non-interactive --no-git-checks --provenance --dry-run'],
    ['bun', false, 'bun publish --tag next --registry https://npm.example.com/ --otp 654321 --access restricted --provenance --dry-run'],
  ] as const)('Then keeps the %s command (berry: %s) with every option', async (packageManager, berry, command) => {
    const { isYarnBerry } = await import('../package-manager')
    vi.mocked(isYarnBerry).mockReturnValue(berry)

    expect(getPublishCommand({
      packageManager,
      tag: 'next',
      registryTarget: { registry: 'https://npm.example.com/', access: 'restricted', otp: '111111' },
      otp: '654321',
      dryRun: true,
      cwd: '/project',
      extraArgs: ['--provenance'],
    })).toBe(command)

    vi.mocked(isYarnBerry).mockReturnValue(false)
  })

  it.each([
    ['npm', 'npm publish --tag latest --yes'],
    ['pnpm', 'pnpm publish --tag latest --no-git-checks'],
    ['yarn', 'yarn publish --tag latest --non-interactive'],
    ['bun', 'bun publish --tag latest'],
  ] as const)('Then keeps the %s command without registry, access nor one-time password', (packageManager, command) => {
    expect(getPublishCommand({
      packageManager,
      tag: 'latest',
      registryTarget: { registry: '' },
      dryRun: false,
      cwd: '/project',
    })).toBe(command)
  })

  it('Then publishes with yarn npm on Yarn Berry', async () => {
    const { isYarnBerry } = await import('../package-manager')
    vi.mocked(isYarnBerry).mockReturnValueOnce(true).mockReturnValueOnce(true)

    expect(getPublishCommand({ ...options, packageManager: 'yarn' })).toBe('yarn npm publish --tag latest --registry https://registry.npmjs.org/ --access public --non-interactive --no-git-checks')
  })
})

describe('Given getPublishCommand function with staging', () => {
  const options = {
    tag: 'latest',
    registryTarget: { ...registryTarget, otp: '111111' },
    dryRun: false,
    cwd: '/project',
  }

  it('Then stages with npm and pnpm, with JSON output and never a one-time password', () => {
    expect(getPublishCommand({
      ...options,
      packageManager: 'npm',
      staged: true,
      otp: '222222',
    }))
      .toBe('npm stage publish --tag latest --registry https://registry.npmjs.org/ --access public --json')
    expect(getPublishCommand({ ...options, packageManager: 'pnpm', staged: true }))
      .toBe('pnpm stage publish --tag latest --registry https://registry.npmjs.org/ --access public --no-git-checks --json')
  })

  it('Then adds the extra arguments and the dry run', () => {
    expect(getPublishCommand({
      ...options,
      packageManager: 'npm',
      staged: true,
      dryRun: true,
      extraArgs: ['--provenance'],
    }))
      .toBe('npm stage publish --tag latest --registry https://registry.npmjs.org/ --access public --json --provenance --dry-run')
  })

  it('Then refuses to stage with yarn and bun, which go through packAndUpload', () => {
    expect(() => getPublishCommand({ ...options, packageManager: 'bun', staged: true })).toThrow(/bun cannot stage a version by itself/)
    expect(() => getPublishCommand({ ...options, packageManager: 'yarn', staged: true })).toThrow(/yarn cannot stage/)
  })

  it('Then uploads a tarball with npm, quoted', () => {
    expect(getPublishCommand({
      ...options,
      packageManager: 'bun',
      staged: true,
      tarball: '/var/relizy pack/it\'s.tgz',
    }))
      .toBe(`npm stage publish '/var/relizy pack/it'\\''s.tgz' --tag latest --registry https://registry.npmjs.org/ --access public --json`)
  })

  it('Then quotes the tarball with double quotes on Windows', () => {
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    expect(getPublishCommand({ ...options, packageManager: 'npm', tarball: 'C:\\Cache\\a.tgz' }))
      .toBe('npm publish "C:\\Cache\\a.tgz" --tag latest --registry https://registry.npmjs.org/ --otp 111111 --access public --yes --json')
    platform.mockRestore()
  })
})

describe('Given the errors of a failed publish', () => {
  it('Then recognizes the ones asking for a one-time password', () => {
    expect(isOtpError(new Error('npm error code EOTP'))).toBe(true)
    expect(isOtpError(new Error('This operation requires a one-time password'))).toBe(true)
    expect(isOtpError(new Error('two-factor authentication required'))).toBe(true)
    expect(isOtpError(new Error('ENEEDAUTH'))).toBe(false)
    expect(isOtpError('otp')).toBe(false)
    expect(isOtpError(null)).toBe(false)
  })

  it('Then ignores the notice npm prints about the tokens that bypass 2FA', () => {
    const notice = 'npm notice npm tokens that bypass 2FA are being restricted for account changes and direct publishing. Learn how to prepare: https://gh.io/npm-gat-bypass2fa-deprecation'
    expect(isOtpError(new Error(`${notice}\nnpm error code E401\nnpm error 401 Unauthorized - GET https://registry.npmjs.org/-/package/maz-ui/trust - {"success":false,"error":"You must be logged in to publish packages."}`))).toBe(false)
    expect(isOtpError(new Error(`${notice}\nnpm error code EOTP\nnpm error This operation requires a one-time password.`))).toBe(true)
  })

  it('Then never takes an error of relizy for a request for a code', () => {
    expect(isOtpError(new TrustedPublisherError('npm refused to set up trusted publishing for maz-ui: log in with "npm login" (a token, even one bypassing 2FA, cannot set it up)'))).toBe(false)
  })

  it('Then recognizes the refusal of a restricted publish', () => {
    expect(isPaymentRequiredError(new Error('npm error code E402'))).toBe(true)
    expect(isPaymentRequiredError(new Error('402 Payment Required'))).toBe(true)
    expect(isPaymentRequiredError(new Error('You must sign up for private packages'))).toBe(true)
    expect(isPaymentRequiredError(new Error('E404'))).toBe(false)
    expect(isPaymentRequiredError(undefined)).toBe(false)
  })
})

describe('Given publishToRegistry function', () => {
  const pkg = { name: 'pkg-a', path: '/project/packages/pkg-a' }
  const options = {
    pkg,
    cwd: '/project',
    packageManager: 'npm' as const,
    registryTarget,
    tag: 'latest',
    dryRun: false,
    packageNameAndVersion: 'pkg-a@1.0.1',
  }
  let chdirSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(execPromise).mockResolvedValue({ stdout: '', stderr: '' })
    chdirSpy = vi.spyOn(process, 'chdir').mockImplementation(() => {})
  })

  afterEach(() => {
    chdirSpy.mockRestore()
  })

  it('Then publishes from the directory of the package with the registry written to the .npmrc, then goes back to the project', async () => {
    const logger = {
      info: vi.fn(),
    }

    await publishToRegistry({ ...options, logger })

    expect(chdirSpy).toHaveBeenNthCalledWith(1, '/project/packages/pkg-a')
    expect(chdirSpy).toHaveBeenLastCalledWith('/project')
    expect(withRegistryNpmrc).toHaveBeenCalledWith(expect.objectContaining({
      cwd: '/project',
      registryTarget,
      packageName: 'pkg-a',
      packageManager: 'npm',
    }))
    expect(execPromise).toHaveBeenCalledWith(
      'npm publish --tag latest --registry https://registry.npmjs.org/ --access public --yes',
      expect.objectContaining({ cwd: '/project/packages/pkg-a', noStdout: true, noStderr: true }),
    )
    expect(logger.info).toHaveBeenCalledWith('Publishing pkg-a@1.0.1 with tag "latest"')
  })

  it('Then names the registry in the logs', async () => {
    const logger = {
      info: vi.fn(),
    }

    await publishToRegistry({ ...options, registryLabel: ' [github]', logger })

    expect(logger.info).toHaveBeenCalledWith('Publishing pkg-a@1.0.1 with tag "latest" [github]')
  })

  it('Then does not publish with yarn or bun in a dry run', async () => {
    const logger = {
      info: vi.fn(),
    }

    await publishToRegistry({
      ...options,
      packageManager: 'bun',
      dryRun: true,
      logger,
    })

    expect(execPromise).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith('[dry-run] Skipping actual publish for pkg-a@1.0.1')
  })

  it('Then returns the output of a staged publish', async () => {
    vi.mocked(execPromise).mockResolvedValue({ stdout: '+ pkg-a@1.0.1 (staged with id x)', stderr: '' })
    const logger = {
      info: vi.fn(),
    }

    await expect(publishToRegistryWithResult({ ...options, staged: true, logger })).resolves.toEqual({ stdout: '+ pkg-a@1.0.1 (staged with id x)' })
    expect(execPromise).toHaveBeenCalledWith('npm stage publish --tag latest --registry https://registry.npmjs.org/ --access public --json', expect.objectContaining({ cwd: '/project/packages/pkg-a' }))
    expect(logger.info).toHaveBeenCalledWith('Staging pkg-a@1.0.1 with tag "latest"')
  })

  it('Then returns an empty output when a dry run skips the command', async () => {
    await expect(publishToRegistryWithResult({ ...options, packageManager: 'yarn', dryRun: true })).resolves.toEqual({ stdout: '' })
    vi.mocked(execPromise).mockResolvedValue(undefined as never)
    await expect(publishToRegistryWithResult(options)).resolves.toEqual({ stdout: '' })
  })

  it('Then goes back to the project when the publish fails', async () => {
    vi.mocked(execPromise).mockRejectedValue(new Error('boom'))

    await expect(publishToRegistry(options)).rejects.toThrow('boom')

    expect(chdirSpy).toHaveBeenLastCalledWith('/project')
  })
})
