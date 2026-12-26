import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { cancel, confirm, log, multiselect, note, outro, select, spinner, text } from '@clack/prompts'
import { execPromise, logger } from '@maz-ui/node'
import { setInteractiveTerminal } from '../../../tests/mocks'
import { getDefaultConfig } from '../../core'
import { readOwnVersion } from '../../core/own-version'
import { init, npmTokenRequired } from '../init'

const CANCEL = Symbol('cancel')

/**
 * The notes shown by init, without their colors (on in CI)
 */
function notes() {
  return vi.mocked(note).mock.calls.map(([text, title]) => [
    stripVTControlCharacters(String(text)),
    title,
  ])
}

vi.mock('@clack/prompts', () => ({
  cancel: vi.fn(),
  confirm: vi.fn(),
  intro: vi.fn(),
  isCancel: (value: unknown) => value === CANCEL,
  log: {
    info: vi.fn(),
    message: vi.fn(),
    step: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
  },
  multiselect: vi.fn(),
  note: vi.fn(),
  outro: vi.fn(),
  select: vi.fn(),
  spinner: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    error: vi.fn(),
  })),
  text: vi.fn(),
}))

/** Every commit type but these ones, as selected in the changelog question */
function typesExcept(...hidden: string[]) {
  return Object.keys(getDefaultConfig().types).filter(type => !hidden.includes(type))
}

// The CI running these tests must not switch the command to the non-interactive mode
vi.mock('../../../../core/src/ci-env', async importActual => ({
  ...await importActual<typeof import('../../../../core/src/ci-env')>(),
  isInCI: () => false,
}))

describe('Given init command', () => {
  let cwd: string

  function write(path: string, content: string) {
    mkdirSync(join(cwd, path, '..'), { recursive: true })
    writeFileSync(join(cwd, path), content)
  }

  function writePackage(path: string, content: Record<string, unknown>) {
    write(join(path, 'package.json'), `${JSON.stringify(content, null, 2)}\n`)
  }

  function read(path: string) {
    return readFileSync(join(cwd, path), 'utf8')
  }

  function readJson(path: string) {
    return JSON.parse(read(path))
  }

  function answer(prompt: unknown, values: unknown[]) {
    for (const value of values) {
      vi.mocked(prompt as (...args: any[]) => Promise<unknown>).mockResolvedValueOnce(value)
    }
  }

  beforeEach(() => {
    cwd = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-init-command-')))
    execFileSync('git', ['init', '--initial-branch=main'], { cwd })
    execFileSync('git', [
      'remote',
      'add',
      'origin',
      'git@github.com:acme/mono.git',
    ], { cwd })
    writePackage('.', {
      name: 'mono',
      private: true,
      packageManager: 'pnpm@9.0.0',
      scripts: { build: 'turbo build' },
    })
    write('pnpm-workspace.yaml', 'packages:\n  - packages/*\n  - tools/*\n')
    writePackage('packages/core', { name: '@acme/core', version: '1.0.0' })
    writePackage('packages/ui', { name: '@acme/ui', version: '0.2.0' })
    writePackage('tools/cfg', { name: '@acme/cfg', version: '0.1.0', private: true })
  })

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true })
    // Also drops the answers a test did not use
    vi.resetAllMocks()
  })

  describe('When relizy is not a dependency of the project', () => {
    it('Then it adds it to the devDependencies with the package manager, at the version running init', async () => {
      await init({ cwd, yes: true })

      const command = `pnpm add -D -w relizy@^${readOwnVersion()}`
      expect(vi.mocked(execPromise)).toHaveBeenCalledWith(command, expect.objectContaining({ cwd }))
      const [changes] = notes().find(([, title]) => title === 'Changes')!
      expect(changes).toContain(`install  relizy in the devDependencies (${command})`)
    })

    it('Then a failed install does not stop init, tells the command to run, and writes nothing that runs relizy', async () => {
      vi.mocked(execPromise).mockRejectedValueOnce(new Error('network error'))

      const result = await init({ cwd, yes: true })

      // Without terminal, lines instead of a spinner
      expect(vi.mocked(spinner)).not.toHaveBeenCalled()
      expect(result.written).toBe(true)
      expect(vi.mocked(log.warn)).toHaveBeenCalledWith(`relizy not installed - network error (run pnpm add -D -w relizy@^${readOwnVersion()})`)
      // The prepare script and the hook would stop the installs and the commits
      expect(readJson('package.json').scripts.prepare).toBeUndefined()
      expect(readJson('package.json').scripts.release).toBe('relizy release')
      expect(existsSync(join(cwd, '.git/hooks/commit-msg'))).toBe(false)
      expect(vi.mocked(note)).toHaveBeenCalledWith('relizy is not installed: the commit-msg hook and the prepare script are not written, they would stop the commits and "pnpm install" - install relizy, then run "npx relizy init" again', expect.any(String))
      expect(vi.mocked(outro)).toHaveBeenCalledWith(expect.stringContaining('relizy is ready'))
    })

    /** pnpm stopping on the build scripts of esbuild, as pnpm 12: relizy written in the package.json and the lockfile, then the error */
    function stopOnIgnoredBuilds() {
      writePackage('.', {
        ...readJson('package.json'),
        devDependencies: { relizy: '^2.0.0' },
      })
      write('pnpm-lock.yaml', 'lockfileVersion: 9.0\nrelizy\n')
      return Promise.reject(new Error('Command failed: pnpm add -D -w relizy\nError: ERR_PNPM_IGNORED_BUILDS\n  Ignored build scripts: esbuild'))
    }

    it('Then pnpm stopping on build scripts of other dependencies awaiting approval installs relizy without approving them', async () => {
      write('pnpm-lock.yaml', 'lockfileVersion: 9.0\n')
      vi.mocked(execPromise).mockImplementationOnce(stopOnIgnoredBuilds)

      const result = await init({ cwd, yes: true })

      const command = `pnpm add -D -w relizy@^${readOwnVersion()}`
      expect(vi.mocked(execPromise)).toHaveBeenCalledWith(`${command} --config.strict-dep-builds=false`, expect.objectContaining({ cwd }))
      expect(result.written).toBe(true)
      expect(readJson('package.json').scripts.prepare).toBe('relizy commitlint --install')
      expect(existsSync(join(cwd, '.git/hooks/commit-msg'))).toBe(true)
      expect(vi.mocked(note)).toHaveBeenCalledWith('Build scripts of other dependencies of the project await the approval of pnpm (relizy has none): run "pnpm approve-builds", "pnpm install" stops on them until then', expect.any(String))
    })

    it('Then pnpm failing again restores the files it changed, and writes nothing that runs relizy', async () => {
      write('pnpm-lock.yaml', 'lockfileVersion: 9.0\n')
      vi.mocked(execPromise).mockImplementationOnce(stopOnIgnoredBuilds).mockImplementationOnce(stopOnIgnoredBuilds)

      const result = await init({ cwd, yes: true })

      const command = `pnpm add -D -w relizy@^${readOwnVersion()}`
      expect(result.written).toBe(true)
      expect(readJson('package.json').devDependencies).toBeUndefined()
      expect(readJson('package.json').scripts.release).toBe('relizy release')
      expect(readJson('package.json').scripts.prepare).toBeUndefined()
      expect(read('pnpm-lock.yaml')).toBe('lockfileVersion: 9.0\n')
      expect(existsSync(join(cwd, '.git/hooks/commit-msg'))).toBe(false)
      expect(vi.mocked(log.warn)).toHaveBeenCalledWith(expect.stringMatching(/^relizy not installed - .*ERR_PNPM_IGNORED_BUILDS/s))
      expect(vi.mocked(log.warn).mock.calls.flat().join('\n')).toContain(`(run "pnpm approve-builds", then "${command}")`)
    })

    it('Then it is not installed again when it is already a dependency', async () => {
      writePackage('.', {
        ...readJson('package.json'),
        devDependencies: { relizy: '^2.0.0' },
      })

      await init({ cwd, yes: true })

      expect(vi.mocked(execPromise)).not.toHaveBeenCalledWith(expect.stringContaining('relizy@'), expect.anything())
    })
  })

  describe('When accepting the detected values', () => {
    it('Then writes the config, completes the package.json and installs the hook without asking', async () => {
      const result = await init({ cwd, yes: true })

      expect(result).toEqual(expect.objectContaining({
        written: true,
        scripts: ['release', 'prepare'],
        configFile: join(cwd, 'relizy.config.ts'),
      }))
      expect(read('relizy.config.ts')).toBe([
        `import { defineConfig } from 'relizy'`,
        '',
        '// All the options: https://relizy.dev/config/overview',
        'export default defineConfig({',
        '  monorepo: {',
        '    versionMode: \'independent\',',
        '    packages: [\'packages/*\'],',
        '  },',
        '  publish: {',
        '    buildCmd: \'pnpm run build\',',
        '  },',
        '})',
        '',
      ].join('\n'))
      expect(readJson('package.json')).toEqual(expect.objectContaining({
        version: '0.0.0',
        // .git/hooks is not versioned: the prepare script writes the hook on the other clones
        scripts: { build: 'turbo build', release: 'relizy release', prepare: 'relizy commitlint --install' },
      }))
      expect(read('.git/hooks/commit-msg')).toContain('relizy commitlint --edit')
      expect(result.hook?.status).toBe('created')
      expect(notes()).toContainEqual([
        expect.stringContaining('commit-msg hook runs relizy commitlint at each commit, in .git/hooks and at each install for the other clones'),
        'Changes',
      ])
      expect(vi.mocked(confirm)).not.toHaveBeenCalled()
    })

    it('Then sets up the AI agents the project already uses', async () => {
      write('CLAUDE.md', '# mono')

      const result = await init({ cwd, yes: true })

      expect(result.agents?.targets).toEqual(['claude'])
      expect(read('.claude/rules/relizy.md')).toContain('Managed by relizy')
      expect(readJson('.mcp.json').mcpServers.relizy.args).toContain('mcp')
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('AI agents (claude)'), 'Changes')
      expect(vi.mocked(log.success)).toHaveBeenCalledWith('Set up the AI agents (.claude/rules/relizy.md, .mcp.json)')
      expect(readJson('package.json').scripts.prepare).toBe('relizy commitlint --install && relizy mcp update')
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('add the script "prepare": "relizy commitlint --install && relizy mcp update"'), 'Changes')
    })

    it('Then appends the rules to an existing prepare script, and leaves one that already runs relizy mcp update or init', async () => {
      write('CLAUDE.md', '# mono')
      write('package.json', JSON.stringify({
        name: 'mono',
        private: true,
        scripts: { prepare: 'husky' },
      }))

      await init({ cwd, yes: true })

      expect(readJson('package.json').scripts.prepare).toBe('husky && relizy commitlint --install && relizy mcp update')

      await init({ cwd, yes: true, force: true })

      expect(readJson('package.json').scripts.prepare).toBe('husky && relizy commitlint --install && relizy mcp update')

      write('package.json', JSON.stringify({
        name: 'mono',
        private: true,
        scripts: { prepare: 'husky && relizy mcp init --no-mcp' },
      }))

      await init({ cwd, yes: true, force: true })

      // The hook installed by the first run is written at each install too
      expect(readJson('package.json').scripts.prepare).toBe('husky && relizy mcp init --no-mcp && relizy commitlint --install')
    })

    it('Then reports the AI agents already set up, and does not set up a project without agent', async () => {
      write('CLAUDE.md', '# mono')
      await init({ cwd, yes: true })
      vi.mocked(log.success).mockClear()

      await init({ cwd, yes: true, force: true })

      // Not set up again
      expect(notes()).toContainEqual([
        expect.stringContaining('AI agents (claude) relizy rules and MCP server already set up'),
        'Changes',
      ])
      expect(vi.mocked(log.success)).not.toHaveBeenCalledWith(expect.stringContaining('AI agents'))

      rmSync(join(cwd, 'CLAUDE.md'))
      rmSync(join(cwd, '.claude'), { recursive: true })
      rmSync(join(cwd, '.mcp.json'))

      const result = await init({ cwd, yes: true, force: true })

      expect(result.agents).toBeUndefined()
      expect(existsSync(join(cwd, '.mcp.json'))).toBe(false)
    })

    it('Then warns when the AI agents cannot be set up', async () => {
      write('CLAUDE.md', '# mono')
      vi.stubEnv('RELIZY_AGENT_DOCS_DIR', join(cwd, 'missing'))

      const result = await init({ cwd, yes: true })

      expect(result.written).toBe(true)
      expect(result.agents).toBeUndefined()
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('AI agents not set up - The rules of relizy for the agents are missing'), expect.any(String))
      vi.unstubAllEnvs()
    })

    it('Then keeps an existing config without --force, and sets up the rest from it', async () => {
      const config = 'export default { release: { publish: false }, social: { slack: { enabled: true } } }'
      write('relizy.config.mjs', config)

      const result = await init({ cwd, yes: true })

      expect(result).toEqual(expect.objectContaining({
        kept: true,
        written: false,
        configFile: join(cwd, 'relizy.config.mjs'),
        scripts: ['release', 'prepare'],
      }))
      expect(read('relizy.config.mjs')).toBe(config)
      expect(existsSync(join(cwd, 'relizy.config.ts'))).toBe(false)
      expect(vi.mocked(note)).toHaveBeenCalledWith('A relizy config already exists (relizy.config.mjs): kept, run with --force to replace it', 'relizy config')
      expect(read('.git/hooks/commit-msg')).toContain('relizy commitlint --edit')
      // The secrets follow the kept config: Slack, nothing published
      const workflow = read('.github/workflows/release.yml')
      expect(workflow).toContain('slack-token')
      expect(workflow).not.toContain('npm-token')
      expect(readJson('package.json').version).toBeUndefined()
    })

    it('Then replaces an existing config of another format with --force', async () => {
      write('relizy.config.mjs', 'export default {}')

      await init({ cwd, yes: true, force: true })

      expect(existsSync(join(cwd, 'relizy.config.mjs'))).toBe(false)
      expect(existsSync(join(cwd, 'relizy.config.ts'))).toBe(true)
    })

    it('Then keeps an existing commit-msg hook', async () => {
      write('.git/hooks/commit-msg', '#!/bin/sh\nnpx commitlint --edit "$1"\n')

      const result = await init({ cwd, yes: true })

      expect(result.hook).toBeUndefined()
      expect(read('.git/hooks/commit-msg')).toBe('#!/bin/sh\nnpx commitlint --edit "$1"\n')
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('A commit-msg hook already exists'), expect.any(String))
      expect(readJson('package.json').scripts.prepare).toBeUndefined()
    })

    it('Then adds relizy commitlint at the end of a plain husky hook, without asking with --yes', async () => {
      mkdirSync(join(cwd, '.husky'))
      write('.husky/commit-msg', 'pnpm exec ls-lint\n')

      const result = await init({ cwd, yes: true })

      expect(result.hook).toMatchObject({ status: 'added' })
      expect(read('.husky/commit-msg')).toBe('pnpm exec ls-lint\nnpx --no -- relizy commitlint --edit "$1"\n')
      expect(vi.mocked(note)).not.toHaveBeenCalledWith(expect.stringContaining('A commit-msg hook already exists'), expect.any(String))
      expect(vi.mocked(log.success)).toHaveBeenCalledWith('Added relizy commitlint to the commit-msg hook (.husky/commit-msg)')
      const [changes] = notes().find(([, title]) => title === 'Changes')!
      expect(changes).toContain('update   commit-msg hook adds relizy commitlint at its end')
    })

    it('Then adds relizy commitlint to a plain hook of .git/hooks, only run once relizy is installed', async () => {
      write('.git/hooks/commit-msg', '#!/bin/sh\nmake lint\n')

      const result = await init({ cwd, yes: true })

      expect(result.hook).toMatchObject({ status: 'added' })
      expect(read('.git/hooks/commit-msg')).toBe('#!/bin/sh\nmake lint\nif [ -e node_modules/.bin/relizy ]; then npx --no -- relizy commitlint --edit "$1"; fi\n')
    })

    it('Then asks before adding relizy commitlint to the hook, and keeps it with the warning when declined', async () => {
      setInteractiveTerminal(true)
      mkdirSync(join(cwd, '.husky'))
      write('.husky/commit-msg', '#!/usr/bin/env sh\necho "checking"\n')
      vi.mocked(confirm).mockImplementation(({ message }) => Promise.resolve(!String(message).startsWith('Add relizy commitlint to the commit-msg hook')))
      vi.mocked(select).mockImplementation(({ initialValue }) => Promise.resolve(initialValue))
      vi.mocked(multiselect).mockImplementation(({ initialValues }) => Promise.resolve([
        ...(initialValues ?? []),
      ]))
      vi.mocked(text).mockImplementation(({ initialValue }) => Promise.resolve(initialValue ?? ''))

      try {
        await init({ cwd })
      }
      finally {
        setInteractiveTerminal(false)
      }

      expect(vi.mocked(confirm)).toHaveBeenCalledWith(expect.objectContaining({ message: 'Add relizy commitlint to the commit-msg hook (.husky/commit-msg)?', initialValue: true }))
      expect(read('.husky/commit-msg')).toBe('#!/usr/bin/env sh\necho "checking"\n')
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('A commit-msg hook already exists (.husky/commit-msg): kept'), expect.any(String))
    })

    it.each([
      ['another commit linter', 'npx --no -- commitlint --edit "$1"\n'],
      ['a script of another language', '#!/usr/bin/env node\nconsole.log(1)\n'],
      ['an exec ending the hook', 'exec < /dev/tty && npx cz --hook || true\n'],
      ['an exit ending the hook', 'make lint\nexit 0\n'],
      ['an exit after then', 'if [ -n "$CI" ]; then exit 0; fi\nmake lint\n'],
    ])('Then keeps a husky hook with %s, with the warning', async (_, content) => {
      mkdirSync(join(cwd, '.husky'))
      write('.husky/commit-msg', content)

      const result = await init({ cwd, yes: true })

      expect(result.hook).toBeUndefined()
      expect(read('.husky/commit-msg')).toBe(content)
      expect(vi.mocked(note)).toHaveBeenCalledWith(`A commit-msg hook already exists (.husky/commit-msg): kept, add "npx --no -- relizy commitlint --edit "$1"" to it to check the commit messages`, expect.any(String))
    })

    it('Then adds the prepare script for a hook of .git/hooks already installed', async () => {
      write('.git/hooks/commit-msg', '#!/bin/sh\nnpx --no -- relizy commitlint --edit "$1"\n')

      const result = await init({ cwd, yes: true })

      expect(result.hook).toBeUndefined()
      expect(readJson('package.json').scripts.prepare).toBe('relizy commitlint --install')
    })

    it('Then does not add the hook to the prepare script with husky, the hook being versioned', async () => {
      mkdirSync(join(cwd, '.husky'))

      await init({ cwd, yes: true })

      expect(read('.husky/commit-msg')).toContain('relizy commitlint --edit')
      expect(readJson('package.json').scripts.prepare).toBeUndefined()
    })

    it('Then writes nothing in dry run', async () => {
      const result = await init({ cwd, yes: true, dryRun: true })

      expect(result.written).toBe(false)
      expect(result.content).toContain('defineConfig')
      expect(existsSync(join(cwd, 'relizy.config.ts'))).toBe(false)
      expect(readJson('package.json').scripts.release).toBeUndefined()
    })

    it('Then names the file after the config name', async () => {
      const result = await init({ cwd, yes: true, configName: 'relizy.standalone' })

      expect(result.configFile).toBe(join(cwd, 'relizy.standalone.config.ts'))
    })
  })

  describe('When answering the questions', () => {
    let restoreTerminal: () => void

    beforeEach(() => {
      restoreTerminal = setInteractiveTerminal(true)
    })

    afterEach(() => {
      restoreTerminal()
    })

    it('Then keeps the existing config and asks the other steps only', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['keep', 'manual', 'integration'])
      // hook, agents, script, workflow, merge preview, apply
      answer(confirm, [true, false, true, true, false, true])

      const result = await init({ cwd })

      expect(result).toEqual(expect.objectContaining({
        kept: true,
        written: false,
        workflow: { file: '.github/workflows/release.yml' },
      }))
      expect(existsSync(join(cwd, '.github/workflows/merge-preview.yml'))).toBe(false)
      expect(read('relizy.config.ts')).toBe('export default {}')
      expect(notes()).toContainEqual([
        expect.stringContaining('keep     relizy.config.ts'),
        'Changes',
      ])
      expect(readJson('package.json').scripts.release).toBe('relizy release')
    })

    it('Then adds nothing to the prepare script when the hook is declined', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['keep', 'manual', 'integration'])
      // hook, agents, script, workflow, merge preview, apply
      answer(confirm, [false, false, true, true, false, true])

      const result = await init({ cwd })

      expect(result.hook).toBeUndefined()
      expect(existsSync(join(cwd, '.git/hooks/commit-msg'))).toBe(false)
      expect(readJson('package.json').scripts.prepare).toBeUndefined()
    })

    it('Then asks before adding the prepare script of the agent rules', async () => {
      write('relizy.config.ts', 'export default {}')
      write('CLAUDE.md', '# mono')
      answer(select, ['keep', 'manual', 'integration'])
      // hook, agents, prepare script, script, workflow, merge preview, apply
      answer(confirm, [
        true,
        true,
        false,
        true,
        true,
        false,
        true,
      ])
      answer(multiselect, [
        ['claude'],
      ])

      await init({ cwd })

      expect(vi.mocked(confirm)).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Update the agent rules at each install?'),
      }))
      expect(read('.claude/rules/relizy.md')).toContain('Managed by relizy')
      // Only the hook, without the agent rules
      expect(readJson('package.json').scripts.prepare).toBe('relizy commitlint --install')
    })

    it('Then asks which agents to set up in a project without agent', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['keep', 'manual', 'integration'])
      // hook, agents, prepare script, script, workflow, merge preview, apply
      answer(confirm, [
        false,
        true,
        false,
        false,
        false,
        false,
        true,
      ])
      answer(multiselect, [
        ['cursor'],
      ])

      const result = await init({ cwd })

      expect(vi.mocked(confirm)).toHaveBeenCalledWith(expect.objectContaining({ message: 'Set up relizy MCP and rules for your AI agents?' }))
      expect(vi.mocked(multiselect)).toHaveBeenCalledWith(expect.objectContaining({ message: 'Which AI agents do you use?', initialValues: [] }))
      expect(result.agents?.targets).toEqual(['agents-md', 'cursor'])
      expect(read('AGENTS.md')).toContain('<!-- BEGIN:relizy -->')
      expect(readJson('.cursor/mcp.json').mcpServers.relizy).toBeDefined()
    })

    it('Then cancels from the existing config, nothing written', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['cancel'])

      const result = await init({ cwd })

      expect(result.written).toBe(false)
      expect(vi.mocked(cancel)).toHaveBeenCalledWith('Init cancelled, nothing written')
      expect(existsSync(join(cwd, '.github/workflows/release.yml'))).toBe(false)
    })

    it('Then stops without writing when a question is cancelled', async () => {
      answer(select, [CANCEL])

      const result = await init({ cwd })

      expect(result.written).toBe(false)
      expect(vi.mocked(cancel)).toHaveBeenCalledWith('Init cancelled')
      expect(existsSync(join(cwd, 'relizy.config.ts'))).toBe(false)
    })

    it('Then writes nothing when the changes are not applied', async () => {
      answer(select, ['publish', 'independent'])
      answer(multiselect, [
        ['packages/*'],
      ])
      answer(confirm, [false, true, false, true, false])

      const result = await init({ cwd })

      expect(result.written).toBe(false)
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('(required, never bumped in independent mode)'), 'Changes')
      expect(vi.mocked(cancel)).toHaveBeenCalledWith('Init cancelled, nothing written')
      expect(existsSync(join(cwd, 'relizy.config.ts'))).toBe(false)
      expect(readJson('package.json').version).toBeUndefined()
    })

    it('Then writes the basic and advanced answers', async () => {
      writeFileSync(join(cwd, '.npmrc'), 'registry=https://npm.acme.dev/\n')
      answer(select, [
        'publish',
        'selective',
        'restricted',
        'append',
      ])
      answer(multiselect, [
        ['packages/*'],
        ['dependencies', 'devDependencies'],
        typesExcept('chore'),
        ['beta', 'canary'],
        ['slack'],
        ['providerRelease'],
      ])
      // advanced, capZeroMajor, rootChangelog, hook, agents, script, workflow, merge preview, apply
      answer(confirm, [
        true,
        false,
        false,
        true,
        false,
        false,
        false,
        false,
        true,
      ])
      answer(text, [
        '',
        'https://npm.acme.dev',
        'pnpm build',
        '#releases',
        'https://acme.dev/changelog',
        'fr',
      ])

      const result = await init({ cwd })

      // The registry of the .npmrc is the default
      expect(vi.mocked(text)).toHaveBeenCalledWith(expect.objectContaining({ message: 'Registry:', initialValue: 'https://npm.acme.dev/' }))
      expect(result.config).toEqual({
        monorepo: {
          versionMode: 'selective',
          packages: ['packages/*'],
        },
        types: { chore: false },
        bump: {
          dependencyTypes: ['dependencies', 'devDependencies'],
          capZeroMajor: false,
        },
        changelog: { rootChangelog: false },
        publish: { access: 'restricted', registry: 'https://npm.acme.dev', buildCmd: 'pnpm build' },
        profiles: {
          beta: {
            description: 'Prerelease under the beta dist-tag',
            bump: { type: 'prerelease', preid: 'beta' },
            publish: { tag: 'beta' },
          },
          canary: {
            description: 'Canary of the current commit under the canary dist-tag, without commit nor tag',
            release: { canary: true },
          },
        },
        social: {
          slack: { enabled: true, channel: '#releases' },
          changelogUrl: 'https://acme.dev/changelog',
        },
        prComment: { mode: 'append' },
        ai: {
          language: 'fr',
          providerRelease: { enabled: true },
        },
      })
      // The root takes the highest package version in selective mode
      expect(readJson('package.json')).toEqual(expect.objectContaining({ version: '1.0.0' }))
      expect(readJson('package.json').scripts.release).toBeUndefined()
      expect(result.scripts).toEqual(['prepare'])
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('SLACK_TOKEN'), 'Next steps')
    })

    it('Then replaces an existing commit-msg hook when confirmed', async () => {
      write('.git/hooks/commit-msg', '#!/bin/sh\nnpx commitlint --edit "$1"\n')
      answer(select, ['version', 'selective'])
      answer(multiselect, [
        ['packages/*', 'tools/*'],
      ])
      // advanced, replace the hook, agents, script, workflow, merge preview, apply
      answer(confirm, [
        false,
        true,
        false,
        true,
        false,
        false,
        true,
      ])

      const result = await init({ cwd })

      expect(result.config).toEqual({
        monorepo: {
          versionMode: 'selective',
          packages: ['packages/*', 'tools/*'],
          privatePackages: 'release',
        },
        release: { publish: false },
      })
      expect(result.hook?.status).toBe('replaced')
      expect(read('.git/hooks/commit-msg')).toContain('relizy commitlint')
    })
  })

  describe('When generating the release workflow of the CI', () => {
    it('Then writes the GitHub Actions workflow without asking, released on demand, with the secrets of the config', async () => {
      const result = await init({ cwd, yes: true })

      expect(result.workflow).toEqual({ file: '.github/workflows/release.yml' })
      expect(result.mergePreview).toEqual({ file: '.github/workflows/merge-preview.yml' })
      expect(read('.github/workflows/merge-preview.yml')).toContain('          command: merge-preview\n')
      const workflow = read('.github/workflows/release.yml')
      expect(workflow).toContain('  workflow_dispatch:\n')
      // eslint-disable-next-line no-template-curly-in-string -- an expression of GitHub Actions
      expect(workflow).toContain('        uses: relizy/action@v2\n        with:\n          release-type: ${{ inputs.release }}\n')
      // eslint-disable-next-line no-template-curly-in-string -- an expression of GitHub Actions
      expect(workflow).toContain('          npm-token: ${{ secrets.NPM_TOKEN }}\n')
      expect(workflow).toContain('      pull-requests: write\n')
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('.github/workflows/release.yml'), 'Changes')
      const [steps] = notes().find(([, title]) => title === 'Next steps')!
      // A local release needs every token, the CI gives GITHUB_TOKEN to the jobs
      expect(steps).toMatch(/Set in \.env +GITHUB_TOKEN \(or gh auth login\)\n +add \.env to \.gitignore\nPreview the release/)
      expect(steps).not.toMatch(/Add the secrets/)
      expect(steps).toMatch(/Trusted publishing +npx relizy trust/)
    })

    it('Then keeps an existing workflow without asking, and still adds the merge preview', async () => {
      write('.github/workflows/release.yml', 'name: Mine\n')

      const result = await init({ cwd, yes: true })

      expect(result.workflow).toBeUndefined()
      expect(result.mergePreview).toEqual({ file: '.github/workflows/merge-preview.yml' })
      expect(read('.github/workflows/release.yml')).toBe('name: Mine\n')
      expect(vi.mocked(note)).toHaveBeenCalledWith('.github/workflows/release.yml already exists: the release workflow is not generated', expect.any(String))
    })

    it('Then adds only the merge preview to a project already set up with --only merge-preview', async () => {
      write('relizy.config.ts', 'export default {}')
      write('.github/workflows/release.yml', 'name: Mine\n')

      const result = await init({
        cwd,
        yes: true,
        only: ['merge-preview'],
      })

      expect(result).toEqual(expect.objectContaining({
        kept: true,
        written: false,
        scripts: [],
        mergePreview: { file: '.github/workflows/merge-preview.yml' },
      }))
      expect(result.hook).toBeUndefined()
      expect(result.workflow).toBeUndefined()
      expect(read('.github/workflows/merge-preview.yml')).toContain('          command: merge-preview\n')
      expect(read('.github/workflows/release.yml')).toBe('name: Mine\n')
      expect(read('relizy.config.ts')).toBe('export default {}')
      expect(readJson('package.json').scripts?.release).toBeUndefined()
      expect(existsSync(join(cwd, '.git/hooks/commit-msg'))).toBe(false)
    })

    it('Then refuses --only without the config step when the project has no config', async () => {
      await expect(init({
        cwd,
        yes: true,
        only: ['merge-preview'],
      })).rejects.toThrow('No relizy config in')
      expect(existsSync(join(cwd, '.github/workflows/merge-preview.yml'))).toBe(false)
    })

    it('Then writes nothing with --no-workflow, nor in dry run where it shows it', async () => {
      await init({ cwd, yes: true, workflow: false })
      expect(existsSync(join(cwd, '.github/workflows/release.yml'))).toBe(false)

      rmSync(join(cwd, 'relizy.config.ts'))
      vi.mocked(note).mockClear()
      await init({ cwd, yes: true, dryRun: true })
      expect(existsSync(join(cwd, '.github/workflows/release.yml'))).toBe(false)
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('name: Release'), '.github/workflows/release.yml')
    })

    it('Then writes the steps of the CLI instead of the relizy action when chosen', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['keep', 'manual', 'cli'])
      // hook, agents, script, workflow, merge preview, apply
      answer(confirm, [false, false, false, true, true, true])

      const restoreTerminal = setInteractiveTerminal(true)
      await init({ cwd }).finally(restoreTerminal)

      for (const file of ['.github/workflows/release.yml', '.github/workflows/merge-preview.yml']) {
        expect(read(file)).not.toContain('relizy/action')
        expect(read(file)).toContain('      - run: pnpm install --frozen-lockfile\n')
      }
      expect(read('.github/workflows/release.yml')).toContain('          pnpm exec relizy release --yes $flag\n')
      expect(read('.github/workflows/merge-preview.yml')).toContain('        run: pnpm exec relizy merge-preview\n')
    })

    it('Then puts the GitLab CI job aside an existing .gitlab-ci.yml, released at each push, with the include to add', async () => {
      execFileSync('git', [
        'remote',
        'set-url',
        'origin',
        'git@gitlab.com:acme/mono.git',
      ], { cwd })
      write('.gitlab-ci.yml', 'test:\n  script: [pnpm test]\n')
      write('.nvmrc', 'v24.11.0\n')
      answer(select, [
        'publish',
        'selective',
        'push',
        'integration',
      ])
      answer(multiselect, [
        ['packages/*'],
      ])
      // advanced, hook, agents, script, workflow, merge preview, apply
      answer(confirm, [
        false,
        false,
        false,
        false,
        true,
        true,
        true,
      ])

      write('.gitignore', 'node_modules\n.env\n')

      const restoreTerminal = setInteractiveTerminal(true)
      const result = await init({ cwd }).finally(restoreTerminal)

      expect(result.workflow).toEqual({ file: '.gitlab/ci/relizy.yml', include: 'include:\n  - local: .gitlab/ci/relizy.yml' })
      expect(read('.gitlab-ci.yml')).toBe('test:\n  script: [pnpm test]\n')
      const job = read('.gitlab/ci/relizy.yml')
      // On gitlab.com: the component of the CI/CD catalog, at each push, with the Node version of the project
      expect(job).toContain('  - component: gitlab.com/relizy/relizy/release@2\n    inputs:\n      when: on_success\n      image: node:24\n')
      expect(job).toContain('  - component: gitlab.com/relizy/relizy/merge-preview@2\n    inputs:\n      image: node:24\n')
      expect(job).not.toContain('RELEASE_TYPE')
      const [steps] = notes().find(([, title]) => title === 'Next steps')!
      expect(steps).toMatch(/Set in \.env +GITLAB_TOKEN\nPreview the release/)
      expect(steps).not.toContain('add .env to .gitignore')
      expect(steps).toMatch(/Add the CI\/CD variables GITLAB_TOKEN\n/)
    })
  })

  describe('When parts of relizy are already set up', () => {
    let restoreTerminal: () => void

    beforeEach(() => {
      restoreTerminal = setInteractiveTerminal(true)
    })

    afterEach(() => {
      restoreTerminal()
    })

    it('Then asks nothing again on a project already set up, and changes nothing', async () => {
      write('CLAUDE.md', '# mono')
      writePackage('.', {
        ...readJson('package.json'),
        devDependencies: { relizy: `^${readOwnVersion()}` },
      })
      await init({ cwd, yes: true })
      // The config written imports relizy, not installed in the temporary project
      write('relizy.config.ts', 'export default {}')
      vi.mocked(note).mockClear()
      answer(select, ['keep'])

      const result = await init({ cwd })

      expect(vi.mocked(confirm)).not.toHaveBeenCalled()
      expect(vi.mocked(select)).toHaveBeenCalledTimes(1)
      expect(result).toEqual(expect.objectContaining({ kept: true, written: false, scripts: [] }))
      expect(vi.mocked(outro)).toHaveBeenCalledWith(expect.stringContaining('relizy is already set up, nothing to change'))
      const [changes] = notes().find(([, title]) => title === 'Changes')!
      expect(changes).toContain('keep     commit-msg hook already runs relizy commitlint')
      expect(changes).toContain('keep     AI agents (claude) relizy rules and MCP server already set up')
      expect(changes).toContain('keep     .github/workflows/release.yml the release workflow, up to date')
      expect(changes).toContain('keep     .github/workflows/merge-preview.yml the merge preview workflow, up to date')
    })

    it('Then offers to replace a workflow written by relizy init and edited since', async () => {
      await init({ cwd, yes: true })
      write('relizy.config.ts', 'export default {}')
      write('.github/workflows/release.yml', `${read('.github/workflows/release.yml')}      - run: echo edited\n`)
      answer(select, ['keep', 'manual', 'integration'])
      // agents, replace the release workflow, apply
      answer(confirm, [false, true, true])

      const result = await init({ cwd })

      expect(vi.mocked(confirm)).toHaveBeenCalledWith(expect.objectContaining({
        message: '.github/workflows/release.yml was edited or generated by an older relizy, replace it?',
      }))
      expect(result.workflow).toEqual({ file: '.github/workflows/release.yml' })
      expect(read('.github/workflows/release.yml')).not.toContain('echo edited')
    })

    it('Then keeps a release job of the project, and writes the merge preview alone on a self-managed GitLab', async () => {
      write('relizy.config.ts', 'export default {}')
      execFileSync('git', [
        'remote',
        'set-url',
        'origin',
        'git@gitlab.acme.net:acme/mono.git',
      ], { cwd })
      write('.gitlab-ci.yml', 'include:\n  - local: .gitlab/ci/release.yml\n')
      write('.gitlab/ci/release.yml', 'release:\n  script:\n    # Releases the packages\n    - pnpm relizy release --yes\n')
      answer(select, ['keep'])
      // hook, agents, script, merge preview, apply
      answer(confirm, [false, false, false, true, true])

      const result = await init({ cwd })

      expect(vi.mocked(confirm)).not.toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('that releases from'),
      }))
      expect(vi.mocked(confirm)).toHaveBeenCalledWith(expect.objectContaining({
        message: 'Preview the release in the merge requests into main? (a comment, and a check that fails when the release would fail)',
      }))
      expect(result.workflow).toBeUndefined()
      expect(result.mergePreview).toEqual({ file: '.gitlab/ci/relizy-merge-preview.yml' })
      expect(read('.gitlab/ci/relizy-merge-preview.yml')).toContain('merge-preview:\n  stage: test\n')
      expect(read('.gitlab-ci.yml')).toBe('include:\n  - local: .gitlab/ci/release.yml\n')
      const [changes] = notes().find(([, title]) => title === 'Changes')!
      expect(changes).toContain('create   .gitlab/ci/relizy-merge-preview.yml merge preview of the merge requests into main')
      expect(changes).toContain('keep     .gitlab/ci/release.yml the release workflow, already set up')
      expect(notes()).toContainEqual([
        expect.stringContaining('Include the preview   include:   - local: .gitlab/ci/relizy-merge-preview.yml in .gitlab-ci.yml'),
        'Next steps',
      ])
    })

    it('Then writes the merge preview alone on GitHub when the release workflow is declined', async () => {
      write('relizy.config.ts', 'export default {}')
      answer(select, ['keep', 'integration'])
      // hook, agents, script, release workflow, merge preview, apply
      answer(confirm, [false, false, false, false, true, true])

      const result = await init({ cwd })

      expect(result.workflow).toBeUndefined()
      expect(result.mergePreview).toEqual({ file: '.github/workflows/merge-preview.yml' })
      expect(existsSync(join(cwd, '.github/workflows/release.yml'))).toBe(false)
    })
  })

  describe('When initializing a standalone package', () => {
    beforeEach(() => {
      rmSync(join(cwd, 'pnpm-workspace.yaml'))
      execFileSync('git', ['remote', 'remove', 'origin'], { cwd })
      writePackage('.', {
        name: 'lib',
        version: '0.4.0',
        publishConfig: { access: 'restricted' },
        scripts: { format: 'prettier -w .', release: 'relizy release --yes' },
        devDependencies: { relizy: '^1.0.0' },
      })
    })

    it('Then keeps an existing release script', async () => {
      const result = await init({ cwd, yes: true, logLevel: 'debug' })

      expect(result.config).toEqual({
        release: { providerRelease: false, prComment: false },
      })
      expect(result.scripts).toEqual(['prepare'])
      expect(readJson('package.json').scripts.release).toBe('relizy release --yes')
      expect(vi.mocked(logger.setLevel)).toHaveBeenCalledWith('debug')
    })

    it('Then warns when the hook cannot be installed outside a git repository', async () => {
      rmSync(join(cwd, '.git'), { recursive: true, force: true })

      const result = await init({ cwd, yes: true })

      expect(result.written).toBe(true)
      expect(result.hook).toBeUndefined()
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('commit-msg hook not installed'), expect.any(String))
    })

    it('Then warns to remove the relizy key of the package.json it replaces', async () => {
      writePackage('.', {
        name: 'lib',
        version: '1.0.0',
        relizy: { types: {} },
      })

      await init({ cwd, yes: true, force: true })

      expect(existsSync(join(cwd, 'package.json'))).toBe(true)
      expect(vi.mocked(note)).toHaveBeenCalledWith(expect.stringContaining('"relizy" key of the package.json'), expect.any(String))
    })

    describe('And answering the questions', () => {
      let restoreTerminal: () => void

      beforeEach(() => {
        restoreTerminal = setInteractiveTerminal(true)
      })

      afterEach(() => {
        restoreTerminal()
      })

      it('Then only asks the questions relevant to a standalone package', async () => {
        answer(select, ['publish', 'restricted'])
        answer(confirm, [true, true, false, false, true])
        answer(multiselect, [
          typesExcept(),
          // No other channel: no profile
          [],
          ['twitter'],
          ['twitter'],
        ])
        answer(text, [
          'prettier -w CHANGELOG.md',
          '',
          '',
          '',
          '',
        ])

        const result = await init({ cwd })

        expect(result.config).toEqual({
          changelog: { formatCmd: 'prettier -w CHANGELOG.md' },
          publish: { access: 'restricted' },
          release: { providerRelease: false, prComment: false },
          social: {
            twitter: { enabled: true },
          },
          ai: {
            social: {
              twitter: { enabled: true },
            },
          },
        })
        expect(vi.mocked(select)).toHaveBeenCalledWith(expect.objectContaining({ message: 'Access of the published packages:', initialValue: 'restricted' }))
        expect(vi.mocked(text)).toHaveBeenCalledWith(expect.objectContaining({
          initialValue: expect.stringContaining('run format'),
        }))
        expect(result.hook).toBeUndefined()
      })

      it('Then leaves the formatting of the changelogs to the formatter detected', async () => {
        writePackage('.', {
          name: 'lib',
          version: '0.4.0',
          scripts: { format: 'prettier -w .' },
          devDependencies: { prettier: '^3.0.0' },
        })
        answer(select, ['publish', 'public'])
        answer(confirm, [true, true, false, false, true])
        answer(multiselect, [
          typesExcept(),
          // No other channel: no profile
          [],
          ['twitter'],
          ['twitter'],
        ])
        answer(text, ['', '', '', '', ''])

        const result = await init({ cwd })

        expect(result.config.changelog).toBeUndefined()
        expect(vi.mocked(text)).toHaveBeenCalledWith(expect.objectContaining({
          message: 'Command formatting the changelogs once written (leave empty to use prettier, detected):',
          initialValue: undefined,
        }))
      })

      it('Then keeps an existing commit-msg hook when the replacement is declined', async () => {
        write('.git/hooks/commit-msg', '#!/bin/sh\nnpx commitlint --edit "$1"\n')
        answer(select, ['version'])
        // advanced, replace the hook, agents, apply
        answer(confirm, [false, false, false, true])

        const result = await init({ cwd })

        expect(result.config).toEqual({
          release: { publish: false, providerRelease: false, prComment: false },
        })
        expect(result.hook).toBeUndefined()
        expect(read('.git/hooks/commit-msg')).toBe('#!/bin/sh\nnpx commitlint --edit "$1"\n')
      })
    })
  })
})

describe('Given the npm token of a project that publishes', () => {
  it('Then requires it only for a restricted package or another registry: trusted publishing needs none on public npmjs', () => {
    expect(npmTokenRequired({ goal: 'publish', access: 'public', registry: 'https://registry.npmjs.org/' })).toBe(false)
    expect(npmTokenRequired({ goal: 'publish', access: 'restricted', registry: 'https://registry.npmjs.org/' })).toBe(true)
    expect(npmTokenRequired({ goal: 'publish', access: 'public', registry: 'https://npm.pkg.github.com/' })).toBe(true)
    expect(npmTokenRequired({ goal: 'version', access: 'restricted' })).toBe(false)
  })
})
