/* eslint-disable no-template-curly-in-string, max-depth, require-await, sonarjs/no-collapsible-if, test/prefer-hooks-in-order -- expressions of GitHub Actions, exhaustive loops */
import type { WorkflowOptions } from '../ci-workflow'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { readReleaseWorkflows } from '@relizy/core'
import { findCiSetup, getMergePreviewWorkflowFile, getWorkflowFile } from '../ci-workflow'

const run = promisify(execFile)
const ROOT = resolve(__dirname, '../../../../..')
const RELEASE_JOB = [
  { name: 'release' },
]

/* ---------------------------------------------------------------- oracle: the real scripts */

const readLines = (file: string) => readFileSync(join(ROOT, file), 'utf8').split('\n')

function blockAt(lines: string[], start: number): string {
  const indent = /^ */.exec(lines[start + 1]!)![0].length
  const block: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && /^ */.exec(line)![0].length < indent) {
      break
    }
    block.push(line.slice(indent))
  }
  return block.join('\n')
}

function actionScript(): string {
  const lines = readLines('integrations/github-action/action.yml')
  const step = lines.indexOf('    - id: release')
  return blockAt(lines, lines.indexOf('      run: |', step))
}

function componentScript(): string {
  const lines = readLines('integrations/gitlab-component/templates/release.yml')
  return blockAt(lines, lines.findIndex((line, index) => line.trim() === '- |' && lines[index + 1]!.includes('release_type=')))
}

let tools: string
let runCount = 0

function setupTools() {
  tools = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-trust-contract-tools-')))
  writeFileSync(join(tools, 'package.json'), JSON.stringify({
    name: 'app',
    devDependencies: { relizy: '*' },
  }))
  mkdirSync(join(tools, 'node_modules/.bin'), { recursive: true })
  mkdirSync(join(tools, 'shims'), { recursive: true })
  mkdirSync(join(tools, 'records'), { recursive: true })
  writeFileSync(join(tools, 'node_modules/.bin/relizy'), `#!/bin/sh
if [ "$2" = "--help" ]; then echo "Usage: relizy release"; exit 0; fi
echo "$@" >> "$ARGS_FILE"
`)
  chmodSync(join(tools, 'node_modules/.bin/relizy'), 0o755)
  writeFileSync(join(tools, 'shims/pnpm'), `#!/bin/sh
[ "$1" = exec ] || exit 1
shift
exec "${join(tools, 'node_modules/.bin')}/$@"
`)
  chmodSync(join(tools, 'shims/pnpm'), 0o755)
}

/** The commands the script of the integration gave to relizy, none when the script fails */
async function execute(script: string, env: Record<string, string>): Promise<string[]> {
  const file = join(tools, 'records', String(runCount++))
  try {
    await run('bash', ['-c', script], {
      cwd: tools,
      env: {
        PATH: `${join(tools, 'shims')}:${process.env.PATH}`,
        HOME: process.env.HOME,
        RUNNER_TEMP: tools,
        ARGS_FILE: file,
        ...env,
      },
    })
    return readFileSync(file, 'utf8').trim().split('\n')
  }
  catch {
    return []
  }
}

/** A release is a relizy release or publish without a dry run */
function isRelease(commands: string[]): boolean {
  return commands.some((command) => {
    const words = command.trim().split(/\s+/)
    return (words[0] === 'release' || words[0] === 'publish') && !words.includes('--dry-run')
  })
}

type Inputs = Record<string, string | undefined>

async function actionRecords(inputs: Inputs): Promise<string[]> {
  return execute(actionScript(), {
    RELIZY_COMMAND: inputs.command ?? 'release',
    RELEASE_TYPE: inputs['release-type'] ?? 'auto',
    RELIZY_PROFILE: inputs.profile ?? '',
    RELIZY_ARGS: inputs.args ?? '',
    RELIZY_REPORT_STATUS: 'auto',
    MERGE_PREVIEW: inputs['merge-preview'] ?? 'false',
    PACKAGE_MANAGER: 'pnpm',
    RELIZY_VERSION: '',
    RELIZY_ACTION_VERSION: '__RELIZY_VERSION__',
  })
}

/** Every value a dynamic input can take at run time: its literals, or its default */
function candidates(raw: Inputs): Inputs[] {
  let combos: Inputs[] = [{}]
  for (const [key, value] of Object.entries(raw)) {
    let values: (string | undefined)[]
    if (value === undefined) {
      values = [undefined]
    }
    else if (/^\$\{\{[\s\S]*\}\}$/.test(value)) {
      values = [
        ...[
          ...value.matchAll(/'([^']+)'/g),
        ].map(match => match[1]),
        undefined,
      ]
    }
    else {
      values = [
        value.replaceAll(/\$\{\{[\s\S]*?\}\}/g, '1'),
      ]
    }
    combos = combos.flatMap(combo => values.map(item => ({ ...combo, [key]: item })))
  }
  return combos
}

async function actionReleases(raw: Inputs): Promise<boolean> {
  for (const combo of candidates(raw)) {
    if (isRelease(await actionRecords(combo))) {
      return true
    }
  }
  return false
}

async function componentReleases(args: string): Promise<boolean> {
  return isRelease(await execute(componentScript(), {
    RELEASE_TYPE: '',
    RELIZY_INPUT_RELEASE_TYPE: 'auto',
    RELIZY_INPUT_PROFILE: '',
    RELIZY_INPUT_ARGS: args,
    RELIZY_INPUT_REPORT_STATUS: 'false',
    RELIZY_INPUT_VERSION: '',
    RELIZY_COMPONENT_VERSION: '__RELIZY_VERSION__',
    CI_PROJECT_DIR: tools,
    pm: 'pnpm',
  }))
}

/* ---------------------------------------------------------------- projects */

let cwd: string

function writeProject(provider: 'github' | 'gitlab' = 'github') {
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({
    name: 'app',
    version: '1.0.0',
    repository: {
      type: 'git',
      url: provider === 'github'
        ? 'https://github.com/acme/app.git'
        : 'https://gitlab.com/acme/app.git',
    },
  }))
}

function write(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), content)
  }
}

function clean() {
  for (const path of ['.github', '.gitlab', '.gitlab-ci.yml']) {
    rmSync(join(cwd, path), { recursive: true, force: true })
  }
}

beforeAll(setupTools)
afterAll(() => rmSync(tools, { recursive: true, force: true }))

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-trust-contract-')))
  writeProject()
})

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true })
})

/* ---------------------------------------------------------------- generated workflows */

const BASE: WorkflowOptions = {
  provider: 'github',
  trigger: 'manual',
  packageManager: 'pnpm',
  branch: 'main',
  yarnBerry: false,
  publish: false,
  prComment: false,
  mergePreview: false,
  twitter: false,
  slack: false,
  teams: false,
  ai: false,
  releaseCommitPrefix: 'chore(release): ',
  gitlabCom: false,
  integration: true,
  pnpmPinned: true,
  registryNeedsToken: false,
}

const FULL: Partial<WorkflowOptions> = {
  nodeVersionFile: '.nvmrc',
  nodeVersion: '24',
  yarnBerry: true,
  prComment: true,
  twitter: true,
  slack: true,
  teams: true,
  ai: true,
  releaseCommitPrefix: 'release: v',
  pnpmPinned: false,
  registryNeedsToken: true,
}

const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const

function optionSets(provider: 'github' | 'gitlab', integration: boolean, trigger: 'manual' | 'push') {
  const sets: { label: string, options: WorkflowOptions }[] = []
  for (const packageManager of PACKAGE_MANAGERS) {
    for (const gitlabCom of provider === 'gitlab'
      ? [true, false]
      : [false]) {
      for (const publish of [true, false]) {
        for (const mergePreview of [true, false]) {
          for (const full of [true, false]) {
            const options: WorkflowOptions = {
              ...BASE,
              ...(full
                ? FULL
                : {}),
              provider,
              integration,
              trigger,
              packageManager,
              gitlabCom,
              publish,
              mergePreview,
            }
            sets.push({
              label: JSON.stringify({
                provider,
                integration,
                trigger,
                packageManager,
                gitlabCom,
                publish,
                mergePreview,
                full,
              }),
              options,
            })
          }
        }
      }
    }
  }
  return sets
}

const withoutHeader = (content: string) => content.split('\n').slice(1).join('\n')

const UNRELATED_GITHUB_JOB = '\n  deploy-docs:\n    runs-on: ubuntu-latest\n    environment: production\n    steps:\n      - run: pnpm docs:deploy\n'
const UNRELATED_GITLAB_JOB = '\ndeploy:\n  stage: deploy\n  environment: production\n  script:\n    - ./deploy.sh\n'
const EXISTING_GITLAB_CI = 'stages:\n  - test\n  - deploy\n\nunit:\n  stage: test\n  script:\n    - pnpm test\n'

/** Writes the release workflow of relizy init as a project would have it, the problems found are returned */
async function checkGenerated(label: string, options: WorkflowOptions, { header, existing }: { header: boolean, existing: boolean }): Promise<string[]> {
  clean()
  const problems: string[] = []
  const gitlab = options.provider === 'gitlab'
  writeProject(options.provider)
  if (gitlab && existing) {
    write({ '.gitlab-ci.yml': EXISTING_GITLAB_CI })
  }
  const file = getWorkflowFile(options, cwd)
  const content = header
    ? file.content
    : withoutHeader(file.content)
  if (!gitlab) {
    write({ [file.path]: content + UNRELATED_GITHUB_JOB })
  }
  else if (existing) {
    write({ [file.path]: content, '.gitlab-ci.yml': `${EXISTING_GITLAB_CI}\n${file.include}\n${UNRELATED_GITLAB_JOB}` })
  }
  else {
    write({ [file.path]: content + UNRELATED_GITLAB_JOB })
  }

  const workflows = await readReleaseWorkflows({ cwd })
  const expectedFile = gitlab
    ? '.gitlab-ci.yml'
    : basename(file.path)
  if (workflows.length !== 1 || workflows[0]!.file !== expectedFile) {
    problems.push(`${label} header=${header} existing=${existing}: workflows ${JSON.stringify(workflows.map(workflow => workflow.file))} instead of ${expectedFile}`)
    return problems
  }
  const [workflow] = workflows
  if (JSON.stringify(workflow!.jobs) !== JSON.stringify(RELEASE_JOB)) {
    problems.push(`${label} header=${header} existing=${existing}: jobs ${JSON.stringify(workflow!.jobs)}`)
  }
  if (workflow!.generated !== (header && !(gitlab && existing))) {
    // The generated file of an included GitLab file is not the file npm matches
    if (!gitlab || !existing) {
      problems.push(`${label} header=${header}: generated ${workflow!.generated}`)
    }
  }
  if (workflow!.provider !== options.provider) {
    problems.push(`${label}: provider ${workflow!.provider}`)
  }
  return problems
}

describe('Given the release workflows written by relizy init', () => {
  const groups = [
    ['github', true, 'manual'],
    ['github', true, 'push'],
    ['github', false, 'manual'],
    ['github', false, 'push'],
    ['gitlab', true, 'manual'],
    ['gitlab', true, 'push'],
    ['gitlab', false, 'manual'],
    ['gitlab', false, 'push'],
  ] as const

  it.each(groups)('When %s runs relizy with its integration=%s and the trigger %s, Then every combination is recognized as exactly the release job', async (provider, integration, trigger) => {
    const problems: string[] = []
    for (const { label, options } of optionSets(provider, integration, trigger)) {
      for (const header of [true, false]) {
        for (const existing of provider === 'gitlab'
          ? [false, true]
          : [false]) {
          problems.push(...await checkGenerated(label, options, { header, existing }))
        }
      }
    }

    expect(problems).toEqual([])
  }, 240_000)
})

describe('Given the merge preview workflows written by relizy init', () => {
  const groups = [
    ['github', true],
    ['github', false],
    ['gitlab', true],
    ['gitlab', false],
  ] as const

  it.each(groups)('When %s runs relizy with its integration=%s, Then no combination is a release, alone or next to the release workflow', async (provider, integration) => {
    const problems: string[] = []
    for (const trigger of ['manual', 'push'] as const) {
      for (const { label, options: base } of optionSets(provider, integration, trigger)) {
        const options = { ...base, mergePreview: true }
        for (const header of [true, false]) {
          for (const existing of provider === 'gitlab'
            ? [false, true]
            : [false]) {
            clean()
            writeProject(provider)
            if (existing) {
              write({ '.gitlab-ci.yml': EXISTING_GITLAB_CI })
            }
            const file = getMergePreviewWorkflowFile(options, cwd)!
            const content = header
              ? file.content
              : withoutHeader(file.content)
            const extra = provider === 'github'
              ? UNRELATED_GITHUB_JOB
              : UNRELATED_GITLAB_JOB
            write({ [file.path]: content + extra })
            if (file.include) {
              write({ '.gitlab-ci.yml': `${EXISTING_GITLAB_CI}\n${file.include}\n` })
            }
            const workflows = await readReleaseWorkflows({ cwd })
            if (workflows.length > 0) {
              problems.push(`${label} header=${header} existing=${existing}: listed ${JSON.stringify(workflows.map(workflow => [workflow.file, workflow.jobs]))}`)
            }
          }
        }

        if (provider === 'github') {
          clean()
          writeProject('github')
          const release = getWorkflowFile(options, cwd)
          const preview = getMergePreviewWorkflowFile(options, cwd)!
          write({ [release.path]: release.content, [preview.path]: preview.content })
          const workflows = await readReleaseWorkflows({ cwd })
          if (JSON.stringify(workflows.map(workflow => workflow.file)) !== JSON.stringify(['release.yml'])) {
            problems.push(`${label}: next to the release ${JSON.stringify(workflows.map(workflow => workflow.file))}`)
          }
        }
      }
    }

    expect(problems).toEqual([])
  }, 240_000)
})

describe('Given the addresses used by the generators', () => {
  it('When a GitHub workflow uses the relizy action of the generator, Then it is the address detected', async () => {
    const { content, path } = getWorkflowFile({ ...BASE }, cwd)
    write({ [path]: content })

    expect(content).toContain('uses: relizy/action@v2')
    expect((await readReleaseWorkflows({ cwd })).flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When a GitLab file includes the release component of the generator, Then it is the address detected', async () => {
    writeProject('gitlab')
    const { content, path } = getWorkflowFile({ ...BASE, provider: 'gitlab', gitlabCom: true }, cwd)
    write({ [path]: content })

    expect(content).toContain('component: gitlab.com/relizy/relizy/release@2')
    expect((await readReleaseWorkflows({ cwd })).flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When a GitLab file includes the merge preview component of the generator, Then it is not a release', async () => {
    writeProject('gitlab')
    const { content, path } = getMergePreviewWorkflowFile({
      ...BASE,
      provider: 'gitlab',
      gitlabCom: true,
      mergePreview: true,
    }, cwd)!
    write({ [path]: content })

    expect(content).toContain('component: gitlab.com/relizy/relizy/merge-preview@2')
    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When the merge preview step of the generator uses the action, Then it is not a release', async () => {
    const { content, path } = getMergePreviewWorkflowFile({ ...BASE, mergePreview: true }, cwd)!
    write({ [path]: content })

    expect(content).toContain('uses: relizy/action@v2')
    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })
})

/* ---------------------------------------------------------------- the commands of the CLI */

function cliCommands(): string[] {
  const source = readFileSync(join(ROOT, 'packages/relizy/src/cli.ts'), 'utf8')
  return [
    ...new Set([
      ...source.matchAll(/program[\t\v\f\r \xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]*\n\s*\.command\('([a-z-]+)/g),
    ].map(match => match[1]!)),
  ]
}

const indentOf = (line: string) => /^ */.exec(line)![0].length
const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, '$2')

describe('Given every command of the CLI as the command of the relizy action', () => {
  const commands = cliCommands()
  const commandValues: (string | undefined)[] = [undefined, ...commands]
  const mergePreviews: (string | undefined)[] = [undefined, 'true', 'false', '\'true\'']
  const argsValues: (string | undefined)[] = [
    undefined,
    '--dry-run',
    '--tag beta',
    '--tag beta --dry-run',
    '${{ inputs.dry && \'--dry-run\' || \'\' }}',
  ]
  const releaseTypes: (string | undefined)[] = [undefined, 'patch']

  it('Then the commands of the CLI are found', () => {
    expect(commands).toEqual(expect.arrayContaining([
      'release',
      'publish',
      'bump',
      'changelog',
      'merge-preview',
      'commitlint',
      'provider-release',
      'social',
      'sync',
      'pr-comment',
    ]))
    expect(commands.length).toBeGreaterThanOrEqual(12)
  })

  it('When each combination of inputs is a job, Then the jobs listed are the ones whose recorded command is a release', async () => {
    const jobs: { name: string, step: string, expected: boolean }[] = []
    for (const command of commandValues) {
      for (const mergePreview of mergePreviews) {
        for (const args of argsValues) {
          // The action refuses a release type with these commands: it never runs relizy
          for (const releaseType of releaseTypes.filter(type => !type || command !== 'publish')) {
            const inputs: Inputs = {
              'command': command,
              'release-type': releaseType,
              'merge-preview': mergePreview && unquote(mergePreview),
              'args': args,
            }
            const raw = Object.entries({
              'command': command,
              'release-type': releaseType,
              'merge-preview': mergePreview,
              'args': args,
            }).filter(([, value]) => value !== undefined)
            const step = [
              '- uses: relizy/action@v2',
              ...(raw.length > 0
                ? [
                    '  with:',
                    ...raw.map(([key, value]) => `    ${key}: ${value}`),
                  ]
                : []),
            ].join('\n')
            jobs.push({ name: `j${jobs.length}`, step, expected: await actionReleases(inputs) })
          }
        }
      }
    }
    expect(jobs.filter(job => job.expected).length).toBeGreaterThan(10)
    expect(jobs.filter(job => !job.expected).length).toBeGreaterThan(100)

    const workflow = [
      'on: workflow_dispatch',
      'jobs:',
      ...jobs.flatMap(job => [
        `  ${job.name}:`,
        '    runs-on: ubuntu-latest',
        '    steps:',
        ...job.step.split('\n').map(line => `      ${line}`),
      ]),
      '',
    ].join('\n')
    write({ '.github/workflows/release.yml': workflow })

    const listed = (await readReleaseWorkflows({ cwd })).flatMap(item => item.jobs.map(job => job.name))
    const expected = jobs.filter(job => job.expected).map(job => job.name)

    expect(listed).toEqual(expected)
  }, 240_000)
})

/* ---------------------------------------------------------------- the snippets of the docs */

interface Snippet { id: string, code: string }

function docsSnippets(): Snippet[] {
  const docs = join(ROOT, 'docs/src')
  const snippets: Snippet[] = []
  for (const file of (readdirSync(docs, { recursive: true }) as string[]).filter(path => path.endsWith('.md')).sort()) {
    const text = readFileSync(join(docs, file), 'utf8')
    let index = 0
    for (const match of text.matchAll(/```ya?ml[^\n]*\n([\s\S]*?)\n```/g)) {
      index++
      if (/relizy\/action@|relizy\/relizy\/[\w-]+@|LouisMazel\/relizy@|gitlab-component\//.test(match[1]!)) {
        snippets.push({ id: `${file}#${index}`, code: match[1]! })
      }
    }
  }
  return snippets
}

function dedent(code: string): string {
  const lines = code.split('\n')
  const min = Math.min(...lines.filter(line => line.trim()).map(indentOf))
  return lines.map(line => line.slice(Math.min(min, indentOf(line)))).join('\n')
}

/** A snippet of steps, or of jobs, becomes a whole workflow */
function wrapGithub(code: string): string {
  if (/^jobs:/m.test(code)) {
    return /^on:/m.test(code)
      ? code
      : `on: workflow_dispatch\n${code}`
  }
  return [
    'on: workflow_dispatch',
    'jobs:',
    '  release:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    ...dedent(code).split('\n').map(line => (line
      ? `      ${line}`
      : line)),
    '',
  ].join('\n')
}

/** The jobs of the snippet with a step of the relizy action, with its inputs as written */
function githubActionSteps(code: string): { job: string, inputs: Inputs }[] {
  const lines = wrapGithub(code).split('\n')
  const steps: { job: string, inputs: Inputs }[] = []
  lines.forEach((line, i) => {
    const match = /^(\s*)(- +)?uses:\s*['"]?(?:relizy\/action|LouisMazel\/relizy)[@/]/.exec(line)
    if (!match) {
      return
    }
    const dashIndent = match[2]
      ? match[1]!.length
      : match[1]!.length - 2
    let start = i
    while (start > 0 && !(indentOf(lines[start]!) === dashIndent && /^\s*- /.test(lines[start]!))) {
      start--
    }
    let end = start + 1
    while (end < lines.length && (!lines[end]!.trim() || lines[end]!.trim().startsWith('#') || indentOf(lines[end]!) > dashIndent)) {
      end++
    }
    const body = lines.slice(start, end)
    body[0] = body[0]!.replace(/^(\s*)- /, '$1  ')
    const keyIndent = dashIndent + 2
    const inputs: Inputs = {}
    const withIndex = body.findIndex(item => indentOf(item) === keyIndent && item.trim() === 'with:')
    if (withIndex >= 0) {
      for (const item of body.slice(withIndex + 1)) {
        if (!item.trim() || item.trim().startsWith('#')) {
          continue
        }
        if (indentOf(item) <= keyIndent) {
          break
        }
        const input = /^\s+([\w-]+):(.*)$/.exec(item)
        if (input && indentOf(item) === keyIndent + 2) {
          inputs[input[1]!] = unquote(input[2]!.trim())
        }
      }
    }
    let job = 'release'
    for (let j = start; j >= 0; j--) {
      const name = /^ {2}([\w-]+):\s*$/.exec(lines[j]!)
      if (name) {
        job = name[1]!
        break
      }
    }
    steps.push({ job, inputs })
  })
  return steps
}

function gitlabComponents(code: string): { name: string, args: string }[] {
  const lines = code.split('\n')
  const components: { name: string, args: string }[] = []
  lines.forEach((line, i) => {
    const match = /^(\s*)- component:\s*['"]?(\S+?)@/.exec(line)
    if (!match) {
      return
    }
    let args = ''
    for (let j = i + 1; j < lines.length && (!lines[j]!.trim() || indentOf(lines[j]!) > match[1]!.length); j++) {
      const input = /^\s+args:(.*)$/.exec(lines[j]!)
      if (input) {
        args = unquote(input[1]!.trim())
      }
    }
    components.push({
      name: match[2]!.split('/').at(-1)!,
      args,
    })
  })
  return components
}

describe('Given the yaml snippets of the docs that hold the relizy action or component', () => {
  const snippets = docsSnippets()
  const isGitlab = (code: string) => /component:\s*\S+/.test(code)

  it('Then enough snippets are found, of both providers', () => {
    expect(snippets.length).toBeGreaterThanOrEqual(20)
    expect(snippets.filter(snippet => isGitlab(snippet.code)).length).toBeGreaterThanOrEqual(8)
    expect(snippets.filter(snippet => !isGitlab(snippet.code)).length).toBeGreaterThanOrEqual(12)
  })

  it('Then the components other than the release one never run relizy release nor publish', () => {
    for (const template of ['merge-preview', 'commitlint']) {
      const script = readFileSync(join(ROOT, `integrations/gitlab-component/templates/${template}.yml`), 'utf8')

      expect(script).not.toMatch(/\$relizy (release|publish)\b/)
    }
  })

  it.each(snippets.map(snippet => [snippet.id, snippet.code]))('When the snippet %s is the workflow of a project, Then it is listed as the real script runs it', async (_id, code) => {
    let expectedJobs: string[]
    if (isGitlab(code!)) {
      writeProject('gitlab')
      write({ '.gitlab-ci.yml': code! })
      let releases = false
      for (const component of gitlabComponents(code!)) {
        releases ||= component.name === 'release' && await componentReleases(component.args)
      }
      expectedJobs = releases
        ? ['release']
        : []
    }
    else {
      write({
        '.github/workflows/docs.yml': wrapGithub(code!),
      })
      expectedJobs = []
      for (const step of githubActionSteps(code!)) {
        if (await actionReleases(step.inputs) && !expectedJobs.includes(step.job)) {
          expectedJobs.push(step.job)
        }
      }
    }

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.flatMap(workflow => workflow.jobs.map(job => job.name))).toEqual(expectedJobs)
    expect(workflows).toHaveLength(expectedJobs.length > 0
      ? 1
      : 0)
  }, 60_000)

  it('Then at least one snippet of each provider releases and one does not', async () => {
    const outcomes = { release: 0, other: 0 }
    for (const snippet of snippets) {
      if (isGitlab(snippet.code)) {
        const releases = (await Promise.all(gitlabComponents(snippet.code).map(async component => component.name === 'release' && await componentReleases(component.args)))).some(Boolean)
        outcomes[releases ? 'release' : 'other']++
      }
      else {
        const releases = (await Promise.all(githubActionSteps(snippet.code).map(step => actionReleases(step.inputs)))).some(Boolean)
        outcomes[releases ? 'release' : 'other']++
      }
    }

    expect(outcomes.release).toBeGreaterThanOrEqual(10)
    expect(outcomes.other).toBeGreaterThanOrEqual(3)
  }, 120_000)
})

/* ---------------------------------------------------------------- relizy init and relizy trust read the same workflows */

describe('Given a project that already releases from its CI, when relizy init looks for its workflow', () => {
  it.each([
    ['double quotes', '- uses: "relizy/action@v2"'],
    ['single quotes', '- uses: \'relizy/action@v2\''],
    ['a sub-path', '- uses: relizy/action/sub@v2'],
    ['the former address', '- uses: LouisMazel/relizy@v2'],
    ['relizy publish', '- run: pnpm relizy publish'],
    ['a version', '- run: npx relizy@2 release --yes'],
    ['no quotes', '- uses: relizy/action@v2'],
    ['the CLI', '- run: pnpm relizy release --yes'],
  ])('Then %s is found, as relizy trust finds it', async (_title, step) => {
    write({
      '.github/workflows/ship.yml': wrapGithub(step),
    })

    expect(findCiSetup(cwd, 'github').release).toBe('.github/workflows/ship.yml')
    expect((await readReleaseWorkflows({ cwd })).map(workflow => workflow.path)).toEqual(['.github/workflows/ship.yml'])
  })

  it.each([
    ['a dry run of the action', '- uses: relizy/action@v2\n  with:\n    args: --dry-run'],
    ['a dry run of the CLI', '- run: pnpm relizy release --dry-run'],
    ['a step named after the command', '- name: relizy release\n  run: pnpm test'],
    ['the merge preview, its inputs first', '- with:\n    command: merge-preview\n  uses: relizy/action@v2'],
    ['the commitlint of the action', '- uses: relizy/action@v2\n  with:\n    command: commitlint'],
  ])('Then %s is not a release, as for relizy trust', async (_title, step) => {
    write({
      '.github/workflows/ship.yml': wrapGithub(step),
    })

    expect(findCiSetup(cwd, 'github').release).toBeUndefined()
    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('Then the file of GitLab that holds the job is found, not the one that includes it', () => {
    writeProject('gitlab')
    write({
      '.gitlab-ci.yml': 'include:\n  - local: /.gitlab/ci/relizy.yml\n',
      '.gitlab/ci/relizy.yml': 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n',
    })

    expect(findCiSetup(cwd, 'gitlab').release).toBe('.gitlab/ci/relizy.yml')
  })

  it('Then a hidden job of GitLab, extended in another file, is found', () => {
    writeProject('gitlab')
    write({ '.gitlab/ci/templates.yml': '.release:\n  script: [relizy release]\n' })

    expect(findCiSetup(cwd, 'gitlab').release).toBe('.gitlab/ci/templates.yml')
  })
})
