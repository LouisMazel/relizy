/* eslint-disable no-template-curly-in-string, require-await, sonarjs/parameterized-tests -- the expressions of GitHub Actions */
import type { ReleaseWorkflow } from '../trust'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import process from 'node:process'
import { readJobsWithoutIdToken } from '../release-workflows'
import { readReleaseWorkflows } from '../trust'

const GITHUB_REPOSITORY_URL = 'https://github.com/acme/app.git'
const GITLAB_REPOSITORY_URL = 'https://gitlab.com/acme/app.git'
const SHA = '0123456789abcdef0123456789abcdef01234567'

let cwd: string

function writeProject(repositoryUrl = GITHUB_REPOSITORY_URL) {
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({
    name: 'app',
    version: '1.0.0',
    repository: { type: 'git', url: repositoryUrl },
  }))
}

function write(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), content)
  }
}

function indent(text: string, spaces: number): string {
  return text.split('\n').map(line => (line
    ? ' '.repeat(spaces) + line
    : line)).join('\n')
}

/** A workflow with one job `release`, whose steps are the given ones */
function workflowWithSteps(steps: string, jobExtra = ''): string {
  return [
    'name: Release',
    'on: workflow_dispatch',
    'jobs:',
    '  release:',
    '    runs-on: ubuntu-latest',
    ...(jobExtra
      ? [
          indent(jobExtra, 4),
        ]
      : []),
    '    steps:',
    '      - uses: actions/checkout@v4',
    indent(steps, 6),
    '',
  ].join('\n')
}

async function jobsOfSteps(steps: string, jobExtra = '') {
  write({
    '.github/workflows/release.yml': workflowWithSteps(steps, jobExtra),
  })
  const workflows = await readReleaseWorkflows({ cwd })
  return workflows.flatMap(workflow => workflow.jobs)
}

const RELEASE_JOB = [
  { name: 'release' },
]

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'relizy-release-workflows-')))
  writeProject()
})

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true })
})

describe('Given a step of the relizy action', () => {
  const releasing: [string, string][] = [
    ['a version tag', '- uses: relizy/action@v2'],
    ['a full version tag', '- uses: relizy/action@v2.14.3'],
    ['a branch', '- uses: relizy/action@main'],
    ['a branch with a slash', '- uses: relizy/action@feat/trust'],
    ['a commit SHA', `- uses: relizy/action@${SHA}`],
    ['a sub-path', '- uses: relizy/action/sub/dir@v2'],
    ['double quotes', '- uses: "relizy/action@v2"'],
    ['single quotes', '- uses: \'relizy/action@v2\''],
    ['uses after with', '- with:\n    release-type: patch\n  uses: relizy/action@v2'],
    ['a trailing comment', '- uses: relizy/action@v2 # pinned'],
    ['an id and a condition', '- id: release\n  if: github.ref == \'refs/heads/main\'\n  uses: relizy/action@v2'],
    ['the former address', '- uses: LouisMazel/relizy@v2'],
    // Kept from the first versions: what may be a fork of the action counts, its inputs apply
    ['a fork', '- uses: acme/relizy-action@v2'],
    ['the former address with a SHA', `- uses: LouisMazel/relizy@${SHA}`],
    ['the command release', '- uses: relizy/action@v2\n  with:\n    command: release'],
    ['the command publish', '- uses: relizy/action@v2\n  with:\n    command: publish'],
    ['the command release in single quotes', '- uses: relizy/action@v2\n  with:\n    command: \'release\''],
    ['the command publish in double quotes', '- uses: relizy/action@v2\n  with:\n    command: "publish"'],
    ['merge-preview false', '- uses: relizy/action@v2\n  with:\n    merge-preview: false'],
    ['merge-preview false as a string', '- uses: relizy/action@v2\n  with:\n    merge-preview: \'false\''],
    ['args without dry run', '- uses: relizy/action@v2\n  with:\n    args: --tag beta --preid beta'],
    ['secrets and a release type', '- uses: relizy/action@v2\n  with:\n    release-type: ${{ inputs.release }}\n    npm-token: ${{ secrets.NPM_TOKEN }}'],
    ['args after other inputs', '- uses: relizy/action@v2\n  with:\n    release-type: minor\n    args: --yes'],
  ]

  const notReleasing: [string, string][] = [
    ['the command merge-preview', '- uses: relizy/action@v2\n  with:\n    command: merge-preview'],
    ['the command commitlint', '- uses: relizy/action@v2\n  with:\n    command: commitlint'],
    ['the command bump', '- uses: relizy/action@v2\n  with:\n    command: bump'],
    ['the command changelog', '- uses: relizy/action@v2\n  with:\n    command: changelog'],
    ['the command provider-release', '- uses: relizy/action@v2\n  with:\n    command: provider-release'],
    ['the command social', '- uses: relizy/action@v2\n  with:\n    command: social'],
    ['the command sync', '- uses: relizy/action@v2\n  with:\n    command: sync'],
    ['the command pr-comment', '- uses: relizy/action@v2\n  with:\n    command: pr-comment'],
    ['a quoted command merge-preview', '- uses: relizy/action@v2\n  with:\n    command: "merge-preview"'],
    ['merge-preview true', '- uses: relizy/action@v2\n  with:\n    merge-preview: true'],
    ['merge-preview true as a string', '- uses: relizy/action@v2\n  with:\n    merge-preview: \'true\''],
    ['merge-preview true in double quotes', '- uses: relizy/action@v2\n  with:\n    merge-preview: "true"'],
    ['a static dry run', '- uses: relizy/action@v2\n  with:\n    args: --dry-run'],
    ['a quoted static dry run', '- uses: relizy/action@v2\n  with:\n    args: \'--dry-run\''],
    ['a dry run among other arguments', '- uses: relizy/action@v2\n  with:\n    args: --tag beta --dry-run --yes'],
    ['a dry run on the release command', '- uses: relizy/action@v2\n  with:\n    command: release\n    args: --dry-run'],
    ['the former address with the command merge-preview', '- uses: LouisMazel/relizy@v2\n  with:\n    command: merge-preview'],
    ['a fork with a dry run', '- uses: acme/relizy-action@v2\n  with:\n    args: --dry-run'],
    ['the former address with a dry run', '- uses: LouisMazel/relizy@v2\n  with:\n    args: --dry-run'],
    ['another action', '- uses: actions/setup-node@v4'],
  ]

  const dynamic: [string, string][] = [
    ['a conditional dry run', '- uses: relizy/action@v2\n  with:\n    args: ${{ inputs.dry && \'--dry-run\' || \'\' }}'],
    ['a dry run chosen by the attempt', '- uses: relizy/action@v2\n  with:\n    args: ${{ github.run_attempt > 1 && \'--skip-existing-versions\' || \'\' }}'],
    ['a dynamic command', '- uses: relizy/action@v2\n  with:\n    command: ${{ inputs.command }}'],
    ['a dynamic merge-preview', '- uses: relizy/action@v2\n  with:\n    merge-preview: ${{ inputs.preview }}'],
    ['an expression among static arguments', '- uses: relizy/action@v2\n  with:\n    args: --pr-number ${{ github.event.pull_request.number }}'],
  ]

  it.each(releasing)('When it uses %s, Then its job releases', async (_title, step) => {
    expect(await jobsOfSteps(step)).toEqual(RELEASE_JOB)
  })

  it.each(notReleasing)('When it uses %s, Then its job does not release and no workflow is listed', async (_title, step) => {
    write({
      '.github/workflows/release.yml': workflowWithSteps(step),
    })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it.each(dynamic)('When it has %s, Then its job may release', async (_title, step) => {
    expect(await jobsOfSteps(step)).toEqual(RELEASE_JOB)
  })
})

describe('Given a run step', () => {
  const releasing: [string, string][] = [
    ['relizy release', '- run: relizy release'],
    ['relizy publish', '- run: relizy publish'],
    ['npx', '- run: npx relizy release --yes'],
    ['npx with a version', '- run: npx --yes relizy@2 release'],
    ['npx with the latest version', '- run: npx relizy@latest publish'],
    ['pnpm exec', '- run: pnpm exec relizy release --yes'],
    ['pnpm dlx', '- run: pnpm dlx relizy release'],
    ['yarn', '- run: yarn relizy release --yes'],
    ['bunx', '- run: bunx relizy release'],
    ['options of the release', '- run: pnpm exec relizy release --canary --tag beta'],
    ['a block script', '- run: |\n    pnpm install\n    pnpm exec relizy release --yes'],
    ['a folded continuation', '- run: |\n    pnpm exec relizy release \\\n      --yes \\\n      --tag beta'],
    ['a dry run on another command only', '- run: |\n    relizy release --dry-run\n    relizy release --yes'],
    ['a dry run on a command of another tool', '- run: |\n    pnpm test --dry-run\n    relizy release --yes'],
    ['a dynamic dry run in the shell', '- run: relizy release ${DRY:+--dry-run}'],
    ['a dynamic dry run of an expression', '- run: relizy release ${{ inputs.dry && \'--dry-run\' || \'\' }}'],
    ['a dynamic dry run of an expression after npx', '- run: npx relizy release ${{ github.event_name == \'push\' && \'--dry-run\' }}'],
    ['a command passed to another action', '- uses: nick-fields/retry@v3\n  with:\n    timeout_minutes: 10\n    max_attempts: 3\n    command: pnpm relizy release'],
    ['a command passed to another action as a publish', '- uses: nick-fields/retry@v3\n  with:\n    max_attempts: 3\n    command: npx relizy publish --yes'],
  ]

  const notReleasing: [string, string][] = [
    ['a static dry run', '- run: relizy release --dry-run'],
    ['a static dry run of publish', '- run: pnpm exec relizy publish --dry-run'],
    ['a dry run among options', '- run: npx relizy release --yes --dry-run'],
    ['a dry run on a continued command', '- run: |\n    pnpm exec relizy release \\\n      --yes \\\n      --dry-run'],
    ['several dry runs', '- run: |\n    relizy release --dry-run\n    relizy publish --dry-run'],
    ['another command of relizy', '- run: relizy changelog'],
    ['the bump command', '- run: pnpm exec relizy bump --patch'],
    ['the merge preview command', '- run: npx relizy merge-preview'],
    ['the commitlint command', '- run: npx relizy commitlint --from origin/main'],
    ['another script', '- run: pnpm test'],
    ['a release script of the project', '- run: pnpm run release'],
    ['a name that mentions the command', '- name: relizy release\n  run: echo hello'],
    ['a name that mentions the publish command', '- name: Run relizy publish\n  run: pnpm build'],
    ['a comment of the script', '- run: |\n    # relizy release\n    echo hello'],
    ['a trailing comment', '- run: echo hello # relizy release'],
    ['a commented step', '# - run: relizy release\n- run: echo hello'],
    ['a name mentioning the command of another action', '- name: relizy publish\n  uses: actions/setup-node@v4'],
  ]

  it.each(releasing)('When it runs %s, Then its job releases', async (_title, step) => {
    expect(await jobsOfSteps(step)).toEqual(RELEASE_JOB)
  })

  it.each(notReleasing)('When it has %s, Then its job does not release and no workflow is listed', async (_title, step) => {
    write({
      '.github/workflows/release.yml': workflowWithSteps(step),
    })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  describe('When only the name of the job mentions the command', () => {
    it('Then the workflow is not listed', async () => {
      write({
        '.github/workflows/release.yml': workflowWithSteps('- run: echo hello', 'name: relizy release'),
      })

      expect(await readReleaseWorkflows({ cwd })).toEqual([])
    })
  })
})

describe('Given a workflow with several jobs', () => {
  const mixed = [
    'name: Pipeline',
    'on: workflow_dispatch',
    'permissions:',
    '  id-token: write',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
    '    environment: test',
    '    steps:',
    '      - run: pnpm test',
    '  preview:',
    '    runs-on: ubuntu-latest',
    '    environment: staging',
    '    steps:',
    '      - uses: relizy/action@v2',
    '        with:',
    '          command: merge-preview',
    '  dry:',
    '    runs-on: ubuntu-latest',
    '    environment: dry',
    '    steps:',
    '      - run: pnpm exec relizy release --dry-run',
    '  stable:',
    '    runs-on: ubuntu-latest',
    '    environment: npm-staged',
    '    steps:',
    '      - uses: relizy/action@v2',
    '  canary:',
    '    runs-on: ubuntu-latest',
    '    environment:',
    '      name: npm-direct',
    '      url: https://example.com',
    '    steps:',
    '      - run: npx relizy release --canary',
    '  republish:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: relizy publish',
    '',
  ].join('\n')

  const expectedJobs = [
    { name: 'stable', environment: 'npm-staged' },
    { name: 'canary', environment: 'npm-direct' },
    { name: 'republish' },
  ]

  it('When jobs preview, dry run, test and release, Then only the releasing jobs are listed, with their own environment', async () => {
    write({ '.github/workflows/release.yml': mixed })

    expect(await readReleaseWorkflows({ cwd })).toEqual([
      {
        provider: 'github',
        file: 'release.yml',
        path: expect.stringContaining('release.yml'),
        repository: 'acme/app',
        generated: false,
        jobs: expectedJobs,
      },
    ])
  })

  it('When the file is generated by relizy init, Then the jobs are judged the same way', async () => {
    write({ '.github/workflows/release.yml': `# Generated by relizy init: https://relizy.dev/guide/github-actions\n${mixed}` })

    const [workflow] = await readReleaseWorkflows({ cwd })

    expect(workflow!.generated).toBe(true)
    expect(workflow!.jobs).toEqual(expectedJobs)
  })

  it('When a job has no environment, Then its environment is not set', async () => {
    write({ '.github/workflows/release.yml': mixed })

    const [workflow] = await readReleaseWorkflows({ cwd })

    expect(workflow!.jobs.at(-1)!.environment).toBeUndefined()
  })
})

describe('Given the workflows of a project', () => {
  const release = workflowWithSteps('- uses: relizy/action@v2')

  it('When a workflow tests, another previews the merge and one releases, Then only the release one is listed', async () => {
    write({
      '.github/workflows/ci.yml': workflowWithSteps('- run: pnpm test'),
      '.github/workflows/merge-preview.yml': workflowWithSteps('- uses: relizy/action@v2\n  with:\n    command: merge-preview'),
      '.github/workflows/release.yml': release,
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.map(workflow => workflow.file)).toEqual(['release.yml'])
  })

  it('When two workflows release, Then both are listed', async () => {
    write({
      '.github/workflows/release.yml': release,
      '.github/workflows/canary.yml': workflowWithSteps('- run: npx relizy release --canary'),
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.map(workflow => workflow.file).sort()).toEqual(['canary.yml', 'release.yml'])
  })

  it('When the workflow has the extension yaml, Then it is listed', async () => {
    write({ '.github/workflows/release.yaml': release })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.map(workflow => workflow.file)).toEqual(['release.yaml'])
  })

  it('When there is no workflow, Then nothing is listed', async () => {
    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When the workflow is listed, Then its path leads to the file in the project', async () => {
    write({ '.github/workflows/release.yml': release })

    const [workflow] = await readReleaseWorkflows({ cwd })

    expect(isAbsolute(workflow!.path)
      ? workflow!.path
      : join(cwd, workflow!.path)).toBe(join(cwd, '.github/workflows/release.yml'))
  })

  it('When the file starts with the header of relizy init, Then it is generated, not when the header comes later', async () => {
    write({
      '.github/workflows/release.yml': `# Generated by relizy init: https://relizy.dev/guide/github-actions\n${release}`,
      '.github/workflows/late.yml': `name: Late\n# Generated by relizy init\n${release.replace('name: Release\n', '')}`,
      '.github/workflows/hand.yml': release,
    })

    const generated = Object.fromEntries((await readReleaseWorkflows({ cwd })).map(workflow => [workflow.file, workflow.generated]))

    expect(generated).toEqual({ 'release.yml': true, 'late.yml': false, 'hand.yml': false })
  })

  it.each([
    ['an https url', 'https://github.com/acme/app', 'acme/app'],
    ['a git+https url', 'git+https://github.com/acme/app.git', 'acme/app'],
    ['an ssh url', 'git@github.com:acme/app.git', 'acme/app'],
  ])('When the repository of the package.json is %s, Then the repository is owner/repo', async (_title, url, repository) => {
    writeProject(url)
    write({ '.github/workflows/release.yml': release })

    const [workflow] = await readReleaseWorkflows({ cwd })

    expect(workflow!.repository).toBe(repository)
  })
})

describe('Given a file passed with files', () => {
  it('When it does not release, Then it is still returned, with every job since none is known to release', async () => {
    write({
      '.github/workflows/deploy.yml': workflowWithSteps('- run: pnpm deploy'),
    })

    const workflows = await readReleaseWorkflows({
      cwd,
      files: ['.github/workflows/deploy.yml'],
    })

    expect(workflows).toEqual([
      expect.objectContaining({
        provider: 'github',
        file: 'deploy.yml',
        repository: 'acme/app',
        jobs: [
          { name: 'release' },
        ],
      }),
    ])
  })

  it('When it releases, Then its jobs are read', async () => {
    write({
      '.github/workflows/publish.yml': workflowWithSteps('- run: npx relizy publish', 'environment: npm'),
    })

    const workflows = await readReleaseWorkflows({
      cwd,
      files: ['.github/workflows/publish.yml'],
    })

    expect(workflows).toEqual([
      expect.objectContaining({
        file: 'publish.yml',
        jobs: [
          { name: 'release', environment: 'npm' },
        ],
      }),
    ])
  })

  it('When it is an absolute path, Then it is returned too', async () => {
    write({
      '.github/workflows/deploy.yml': workflowWithSteps('- run: pnpm deploy'),
    })

    const workflows = await readReleaseWorkflows({
      cwd,
      files: [
        join(cwd, '.github/workflows/deploy.yml'),
      ],
    })

    expect(workflows.map(workflow => workflow.file)).toEqual(['deploy.yml'])
  })

  it('When other workflows exist, Then it is read too, with the ones found', async () => {
    write({
      '.github/workflows/release.yml': workflowWithSteps('- uses: relizy/action@v2'),
      '.github/workflows/publish.yml': workflowWithSteps('- run: npx relizy publish'),
    })

    const workflows = await readReleaseWorkflows({
      cwd,
      files: ['.github/workflows/publish.yml'],
    })

    expect(workflows.map(workflow => workflow.file)).toEqual(['publish.yml', 'release.yml'])
  })

  it('When it is a GitLab file, Then it is returned with the provider gitlab', async () => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({ '.gitlab-ci.yml': 'unit:\n  script:\n    - pnpm test\n' })

    const workflows = await readReleaseWorkflows({
      cwd,
      files: ['.gitlab-ci.yml'],
    })

    expect(workflows).toEqual([
      expect.objectContaining({
        provider: 'gitlab',
        file: '.gitlab-ci.yml',
        repository: 'acme/app',
        jobs: [
          { name: 'unit' },
        ],
      }),
    ])
  })
})

describe('Given the relizy component of GitLab CI', () => {
  beforeEach(() => {
    writeProject(GITLAB_REPOSITORY_URL)
  })

  async function read(gitlabCi: string, others: Record<string, string> = {}): Promise<ReleaseWorkflow[]> {
    write({ '.gitlab-ci.yml': gitlabCi, ...others })
    return readReleaseWorkflows({ cwd })
  }

  const include = (component: string) => `include:\n  - component: ${component}\n`

  const releasing: [string, string][] = [
    [
      'the current address',
      include('gitlab.com/relizy/relizy/release@2'),
    ],
    [
      'a full version',
      include('gitlab.com/relizy/relizy/release@2.4.1'),
    ],
    [
      'the latest version',
      include('gitlab.com/relizy/relizy/release@~latest'),
    ],
    [
      'a branch',
      include('gitlab.com/relizy/relizy/release@main'),
    ],
    [
      'another host',
      include('gitlab.example.com/relizy/relizy/release@2'),
    ],
    [
      'a host given by a variable',
      include('$CI_SERVER_FQDN/relizy/relizy/release@2'),
    ],
    [
      'the former address',
      include('gitlab.com/relizy/gitlab-component/release@2'),
    ],
    ['a single include object', 'include:\n  component: gitlab.com/relizy/relizy/release@2\n'],
    ['other includes before', 'include:\n  - template: Security/SAST.gitlab-ci.yml\n  - project: acme/ci\n    file: /base.yml\n  - component: gitlab.com/relizy/relizy/release@2\n'],
    ['other includes after', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n  - remote: https://example.com/ci.yml\n  - local: /missing/file.yml\n'],
    ['inputs', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n    inputs:\n      when: on_success\n      image: node:24\n      args: --tag beta --preid beta\n'],
    ['rules', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n    rules:\n      - if: $RESUME_RELEASE != "true"\n'],
    ['its merge preview next to it', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n  - component: gitlab.com/relizy/relizy/merge-preview@2\n'],
    ['a quoted component', 'include:\n  - component: "gitlab.com/relizy/relizy/release@2"\n'],
  ]

  const notReleasing: [string, string][] = [
    [
      'the merge preview component',
      include('gitlab.com/relizy/relizy/merge-preview@2'),
    ],
    [
      'the commitlint component',
      include('gitlab.com/relizy/relizy/commitlint@2'),
    ],
    ['both of them', 'include:\n  - component: gitlab.com/relizy/relizy/merge-preview@2\n  - component: gitlab.com/relizy/relizy/commitlint@2\n'],
    ['a static dry run in the args', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n    inputs:\n      args: --dry-run\n'],
    ['a dry run among the args', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n    inputs:\n      args: --tag beta --dry-run\n'],
    [
      'another component',
      include('gitlab.com/acme/ci/release@2'),
    ],
  ]

  it.each(releasing)('When it is included with %s, Then the job release is listed', async (_title, gitlabCi) => {
    const workflows = await read(gitlabCi)

    expect(workflows).toEqual([
      {
        provider: 'gitlab',
        file: '.gitlab-ci.yml',
        path: expect.stringContaining('.gitlab-ci.yml'),
        repository: 'acme/app',
        generated: false,
        jobs: RELEASE_JOB,
      },
    ])
  })

  it.each(notReleasing)('When it is %s, Then no workflow is listed', async (_title, gitlabCi) => {
    expect(await read(gitlabCi)).toEqual([])
  })

  it('When the release is included twice with different rules, Then the job release is listed once', async () => {
    const workflows = await read([
      'include:',
      '  - component: gitlab.com/relizy/relizy/release@2',
      '    rules:',
      '      - if: $RESUME_RELEASE != "true"',
      '  - component: gitlab.com/relizy/relizy/release@2',
      '    inputs:',
      '      args: --skip-existing-versions',
      '    rules:',
      '      - if: $RESUME_RELEASE == "true"',
      '',
    ].join('\n'))

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When the project adds an environment to the job release, Then it is the environment of the job', async () => {
    const workflows = await read(`${include('gitlab.com/relizy/relizy/release@2')}\nrelease:\n  environment: production\n`)

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual([
      { name: 'release', environment: 'production' },
    ])
  })

  it('When the environment of the job release is an object, Then its name is the environment', async () => {
    const workflows = await read(`${include('gitlab.com/relizy/relizy/release@2')}\nrelease:\n  environment:\n    name: production\n    url: https://example.com\n`)

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual([
      { name: 'release', environment: 'production' },
    ])
  })

  it('When the project adds other keys to the job release, Then it is still the only job', async () => {
    const workflows = await read(`${include('gitlab.com/relizy/relizy/release@2')}\nrelease:\n  artifacts:\n    paths: [relizy-summary.md]\n`)

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When another job has an environment, Then it does not leak into the job release', async () => {
    const workflows = await read(`${include('gitlab.com/relizy/relizy/release@2')}\ndeploy:\n  stage: deploy\n  environment: production\n  script:\n    - ./deploy.sh\n`)

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When only another job has an environment and the component does not release, Then no workflow is listed', async () => {
    const workflows = await read(`${include('gitlab.com/relizy/relizy/merge-preview@2')}\ndeploy:\n  environment: production\n  script:\n    - ./deploy.sh\n`)

    expect(workflows).toEqual([])
  })
})

describe('Given a job of GitLab CI written out', () => {
  beforeEach(() => {
    writeProject(GITLAB_REPOSITORY_URL)
  })

  async function jobsOf(gitlabCi: string, others: Record<string, string> = {}) {
    write({ '.gitlab-ci.yml': gitlabCi, ...others })
    const workflows = await readReleaseWorkflows({ cwd })
    return workflows.flatMap(workflow => workflow.jobs)
  }

  it('When its script runs relizy release, Then the job is listed with its environment', async () => {
    expect(await jobsOf('publish:\n  stage: deploy\n  environment: npm\n  script:\n    - pnpm exec relizy release --yes\n')).toEqual([
      { name: 'publish', environment: 'npm' },
    ])
  })

  it('When its script is a block with several commands, Then each one is judged alone', async () => {
    const gitlabCi = [
      'dry:',
      '  script:',
      '    - |',
      '      relizy release --dry-run',
      '      relizy bump --dry-run',
      'publish:',
      '  script:',
      '    - |',
      '      relizy release --dry-run',
      '      npx relizy publish --yes',
      '',
    ].join('\n')

    expect(await jobsOf(gitlabCi)).toEqual([
      { name: 'publish' },
    ])
  })

  it('When its script only has a dry run, Then no workflow is listed', async () => {
    write({ '.gitlab-ci.yml': 'release:\n  script:\n    - npx relizy release --dry-run\n' })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When its script mentions the command in a comment, Then no workflow is listed', async () => {
    write({ '.gitlab-ci.yml': 'build:\n  script:\n    # relizy release\n    - pnpm build\n' })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When it extends a hidden job that holds the script, Then the job is listed and the hidden job is not', async () => {
    const gitlabCi = [
      '.publish:',
      '  environment: npm',
      '  script:',
      '    - npx relizy release --yes',
      'publish:',
      '  extends: .publish',
      '  stage: deploy',
      '',
    ].join('\n')

    expect(await jobsOf(gitlabCi)).toEqual([
      { name: 'publish', environment: 'npm' },
    ])
  })

  it('When it extends several hidden jobs, Then the script and the environment of the parents apply', async () => {
    const gitlabCi = [
      '.script:',
      '  script:',
      '    - pnpm exec relizy release --yes',
      '.env:',
      '  environment: npm',
      'publish:',
      '  extends: [.script, .env]',
      '',
    ].join('\n')

    expect(await jobsOf(gitlabCi)).toEqual([
      { name: 'publish', environment: 'npm' },
    ])
  })

  it('When it overrides the environment of the hidden job, Then its own environment applies', async () => {
    const gitlabCi = [
      '.publish:',
      '  environment: npm',
      '  script:',
      '    - npx relizy release --yes',
      'publish:',
      '  extends: .publish',
      '  environment: production',
      '',
    ].join('\n')

    expect(await jobsOf(gitlabCi)).toEqual([
      { name: 'publish', environment: 'production' },
    ])
  })

  it('When a hidden job is not extended, Then it is not a job', async () => {
    write({ '.gitlab-ci.yml': '.publish:\n  script:\n    - npx relizy release --yes\n' })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })
})

describe('Given a .gitlab-ci.yml that includes a local file', () => {
  beforeEach(() => {
    writeProject(GITLAB_REPOSITORY_URL)
  })

  it.each([
    ['a relative path', '.gitlab/ci/release.yml'],
    ['a path from the root', '/.gitlab/ci/release.yml'],
  ])('When the local file holds the job with %s, Then the workflow is .gitlab-ci.yml with the job of the file', async (_title, local) => {
    write({
      '.gitlab-ci.yml': `stages: [test, deploy]\n\ninclude:\n  - local: ${local}\n`,
      '.gitlab/ci/release.yml': 'release:\n  stage: deploy\n  environment: production\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\n  script:\n    - pnpm exec relizy release --yes\n',
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows).toEqual([
      {
        provider: 'gitlab',
        file: '.gitlab-ci.yml',
        path: expect.stringContaining('.gitlab-ci.yml'),
        repository: 'acme/app',
        generated: false,
        jobs: [
          { name: 'release', environment: 'production' },
        ],
      },
    ])
  })

  it('When the local file includes the component, Then the job release is listed in .gitlab-ci.yml', async () => {
    write({
      '.gitlab-ci.yml': 'include:\n  - local: .gitlab/ci/relizy.yml\n',
      '.gitlab/ci/relizy.yml': '# Generated by relizy init: https://relizy.dev/guide/gitlab-ci\ninclude:\n  - component: gitlab.com/relizy/relizy/release@2\n',
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.map(workflow => workflow.file)).toEqual(['.gitlab-ci.yml'])
    expect(workflows[0]!.jobs).toEqual(RELEASE_JOB)
  })

  it('When the local file only holds a merge preview, Then no workflow is listed', async () => {
    write({
      '.gitlab-ci.yml': 'include:\n  - local: .gitlab/ci/merge-preview.yml\n',
      '.gitlab/ci/merge-preview.yml': 'include:\n  - component: gitlab.com/relizy/relizy/merge-preview@2\n',
    })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When the environment is in .gitlab-ci.yml and the job in the local file, Then the job has the environment', async () => {
    write({
      '.gitlab-ci.yml': 'include:\n  - local: .gitlab/ci/relizy.yml\n\nrelease:\n  environment: production\n',
      '.gitlab/ci/relizy.yml': 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n',
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual([
      { name: 'release', environment: 'production' },
    ])
  })

  it('When the local file does not exist, Then the job of .gitlab-ci.yml is still read', async () => {
    write({ '.gitlab-ci.yml': 'include:\n  - local: .gitlab/ci/missing.yml\n\nrelease:\n  script:\n    - relizy release\n' })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })
})

describe('Given a workflow that cannot be fully read', () => {
  it('When GitLab CI uses !reference, Then it does not throw and still finds the component', async () => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({
      '.gitlab-ci.yml': [
        'include:',
        '  - component: gitlab.com/relizy/relizy/release@2',
        '',
        '.setup:',
        '  script:',
        '    - echo setup',
        '',
        'deploy:',
        '  script:',
        '    - !reference [.setup, script]',
        '    - ./deploy.sh',
        '',
      ].join('\n'),
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual(RELEASE_JOB)
  })

  it('When a script of GitLab CI uses !reference around the command, Then the command is still found', async () => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({ '.gitlab-ci.yml': '.setup:\n  script:\n    - echo setup\n\npublish:\n  script:\n    - !reference [.setup, script]\n    - npx relizy release --yes\n' })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.flatMap(workflow => workflow.jobs)).toEqual([
      { name: 'publish' },
    ])
  })

  it('When GitLab CI is invalid YAML, Then it does not throw', async () => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({ '.gitlab-ci.yml': 'release: [unclosed\n  script: - : :\n\t bad' })

    await expect(readReleaseWorkflows({ cwd })).resolves.toBeInstanceOf(Array)
  })

  it('When a GitHub workflow is invalid YAML, Then it does not throw', async () => {
    write({ '.github/workflows/release.yml': 'jobs: [unclosed\n  steps: - : :\n\t bad' })

    await expect(readReleaseWorkflows({ cwd })).resolves.toBeInstanceOf(Array)
  })

  it('When a GitHub workflow is empty, Then it does not throw and is not listed', async () => {
    write({ '.github/workflows/release.yml': '' })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it('When a valid workflow sits next to an invalid one, Then the valid one is listed', async () => {
    write({
      '.github/workflows/broken.yml': 'jobs: [unclosed\n\t bad',
      '.github/workflows/release.yml': workflowWithSteps('- uses: relizy/action@v2'),
    })

    const workflows = await readReleaseWorkflows({ cwd })

    expect(workflows.map(workflow => workflow.file)).toContain('release.yml')
  })
})

describe('Given the job environments of GitHub', () => {
  it('When the environment is a string, Then it is the environment', async () => {
    expect(await jobsOfSteps('- uses: relizy/action@v2', 'environment: production')).toEqual([
      { name: 'release', environment: 'production' },
    ])
  })

  it('When the environment is an object, Then its name is the environment', async () => {
    expect(await jobsOfSteps('- uses: relizy/action@v2', 'environment:\n  name: production\n  url: https://example.com')).toEqual([
      { name: 'release', environment: 'production' },
    ])
  })

  it('When the job has no environment, Then none is set', async () => {
    expect(await jobsOfSteps('- uses: relizy/action@v2')).toEqual([
      { name: 'release' },
    ])
  })
})

describe('Given what GitHub, GitLab and the shell make of a file', () => {
  const gitlabJobs = async (lines: string[], files: Record<string, string> = {}) => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({ ...files, '.gitlab-ci.yml': `${lines.join('\n')}\n` })
    return (await readReleaseWorkflows({ cwd })).map(workflow => workflow.jobs)
  }

  it.each([
    ['an expression with an operator before a static dry run', '- run: relizy release ${{ inputs.tag || \'\' }} --dry-run'],
    ['a shell comment in a block', '- run: |\n    pnpm test # then relizy release'],
    ['another command that starts the same', '- run: relizy release-notes'],
    ['a script of the project that starts the same', '- run: pnpm relizy publish-docs'],
  ])('When a step has %s, Then it does not publish', async (_title, step) => {
    write({
      '.github/workflows/release.yml': workflowWithSteps(step),
    })

    expect(await readReleaseWorkflows({ cwd })).toEqual([])
  })

  it.each([
    ['a dry run then the release on one line', '- run: relizy release --dry-run && relizy release --yes'],
    ['a release, or a message, then a dry run', '- run: relizy release || relizy release --dry-run'],
    ['a pipe to a command with its own dry run', '- run: relizy release | ./notify --dry-run'],
    ['a shell expression with a space', '- run: relizy release ${DRY_RUN:+ --dry-run}'],
    ['the command in its environment', '- run: $COMMAND\n  env:\n    COMMAND: relizy release'],
    ['an owner in capitals', '- uses: Relizy/Action@v2'],
  ])('When a step has %s, Then it publishes', async (_title, step) => {
    expect(await jobsOfSteps(step)).toEqual(RELEASE_JOB)
  })

  it('When the command is in the environment of the job, Then the job publishes', async () => {
    expect(await jobsOfSteps('- run: $COMMAND', 'env:\n  COMMAND: relizy release')).toEqual(RELEASE_JOB)
  })

  it('When jobs call reusable workflows, Then the one of relizy and the one given the command publish', async () => {
    write({
      '.github/workflows/release.yml': [
        'jobs:',
        '  relizy:',
        '    uses: acme/ci/.github/workflows/relizy-release.yml@v1',
        '  command:',
        '    uses: acme/ci/.github/workflows/run.yml@v1',
        '    with:',
        '      command: pnpm relizy release --yes',
        '  other:',
        '    uses: acme/ci/.github/workflows/test.yml@v1',
        '',
      ].join('\n'),
    })

    expect((await readReleaseWorkflows({ cwd })).map(workflow => workflow.jobs)).toEqual([
      [
        { name: 'relizy' },
        { name: 'command' },
      ],
    ])
  })

  it('When a job merges an anchor, Then it gets its script and its environment, the first anchor first, its own keys over them', async () => {
    expect(await gitlabJobs([
      '.first: &first',
      '  environment: first',
      '.second: &second',
      '  environment: second',
      '  script: [relizy release]',
      'merged:',
      '  <<: *second',
      'several:',
      '  <<: [*first, *second]',
      'replaced:',
      '  <<: *second',
      '  script: [pnpm test]',
    ])).toEqual([
      [
        { name: 'merged', environment: 'second' },
        { name: 'several', environment: 'first' },
      ],
    ])
  })

  it('When a job extends another one and replaces its script, Then it does not publish', async () => {
    expect(await gitlabJobs([
      '.release:',
      '  script: [relizy release]',
      'test:',
      '  extends: .release',
      '  script: [pnpm test]',
    ])).toEqual([])
  })

  it('When a script is a !reference to the one of another job, Then it publishes', async () => {
    expect(await gitlabJobs([
      '.release:',
      '  script: [relizy release]',
      'publish:',
      '  script:',
      '    - !reference [.release, script]',
    ])).toEqual([
      [
        { name: 'publish' },
      ],
    ])
  })

  it.each([
    ['extends', '.a:\n  extends: .b\n.b:\n  extends: .a\njob:\n  extends: .a\n  script: [relizy release]\n'],
    ['!reference', '.a:\n  script:\n    - !reference [.a, script]\njob:\n  script:\n    - !reference [.a, script]\n    - relizy release\n'],
  ])('When the jobs refer to each other with %s, Then it ends', async (_title, code) => {
    expect(await gitlabJobs([code])).toEqual([
      [
        { name: 'job' },
      ],
    ])
  })

  it('When local files include each other, Then each one is read once', async () => {
    expect(await gitlabJobs(['include: /.gitlab/a.yml'], {
      '.gitlab/a.yml': 'include: /.gitlab/b.yml\n',
      '.gitlab/b.yml': 'include: /.gitlab/a.yml\npublish:\n  script: [relizy release]\n',
    })).toEqual([
      [
        { name: 'publish' },
      ],
    ])
  })

  it('When the local include is a pattern and the project changes a key of its job, Then both are merged', async () => {
    expect(await gitlabJobs([
      'include:',
      '  - local: /ci/*.yml',
      'publish:',
      '  environment: npm',
    ], {
      'ci/publish.yml': 'publish:\n  script: [relizy release]\n',
    })).toEqual([
      [
        { name: 'publish', environment: 'npm' },
      ],
    ])
  })

  it('When the local include and the project both include a component, Then the release one is kept', async () => {
    expect(await gitlabJobs(['include:', '  - local: /ci/release.yml', '  - component: gitlab.com/relizy/relizy/commitlint@2'], {
      'ci/release.yml': 'include:\n  - component: gitlab.com/relizy/relizy/release@2\n',
    })).toEqual([RELEASE_JOB])
  })

  it('When a local include leads out of the project, Then it is not read', async () => {
    const outside = `${cwd}-outside.yml`
    writeFileSync(outside, 'publish:\n  script: [relizy release]\n')
    try {
      expect(await gitlabJobs([`include: /../${outside.split('/').at(-1)}`])).toEqual([])
    }
    finally {
      rmSync(outside)
    }
  })

  // Root reads every file
  it.skipIf(process.getuid?.() === 0)('When a local include cannot be read, Then the rest is', async () => {
    write({ 'ci/locked.yml': 'other:\n  script: [pnpm test]\n' })
    chmodSync(join(cwd, 'ci/locked.yml'), 0o000)

    expect(await gitlabJobs(['include: /ci/*.yml', 'publish:', '  script: [relizy release]'])).toEqual([
      [
        { name: 'publish' },
      ],
    ])
  })

  it.each([
    ['${{ '],
    ['$[[ '],
    ['${'],
  ])('When a script holds thousands of unclosed %s, Then it is read fast', async (opening) => {
    write({
      '.github/workflows/release.yml': workflowWithSteps(`- run: "${opening.repeat(30_000)}"`),
    })
    const start = performance.now()

    await readReleaseWorkflows({ cwd })

    expect(performance.now() - start).toBeLessThan(2000)
  })

  it('When the file starts with a spec header, Then its jobs are read', async () => {
    expect(await gitlabJobs([
      'spec:',
      '  inputs:',
      '    tag:',
      '---',
      'publish:',
      '  environment: npm',
      '  script: [relizy release]',
    ])).toEqual([
      [
        { name: 'publish', environment: 'npm' },
      ],
    ])
  })

  it('When a given file does not release, Then the global keys of GitLab are not jobs', async () => {
    writeProject(GITLAB_REPOSITORY_URL)
    write({ '.gitlab-ci.yml': 'variables:\n  A: b\ndefault:\n  image: node\nworkflow:\n  name: ci\nunit:\n  script: [pnpm test]\n' })

    expect((await readReleaseWorkflows({
      cwd,
      files: ['.gitlab-ci.yml'],
    })).map(workflow => workflow.jobs)).toEqual([
      [
        { name: 'unit' },
      ],
    ])
  })

  it.each([
    ['.github/workflows/release.yml', 'jobs:\n  release:\n    steps:\n      - uses: relizy/action@v2\n  bad: [\n'],
    ['.github/workflows/release.yml', 'jobs:\n  release:\n    steps:\n      - run: relizy release\n  bad: [\n'],
    ['.gitlab-ci.yml', 'include:\n  - component: gitlab.com/relizy/relizy/release@2\nbad: [\n'],
  ])('When %s cannot be parsed but its text releases, Then it is listed without job', async (file, code) => {
    write({ [file]: code })

    expect((await readReleaseWorkflows({ cwd })).map(workflow => [workflow.path, workflow.jobs])).toEqual([
      [file, []],
    ])
  })
})

describe('Given the releasing jobs and the OIDC ID token of npm', () => {
  const github = (code: string) => readJobsWithoutIdToken({ provider: 'github', code })
  const gitlab = (code: string) => readJobsWithoutIdToken({ provider: 'gitlab', code })
  const release = '    steps:\n      - run: pnpm relizy release --yes\n'

  it('When a GitHub job has id-token: write, in its permissions or the ones of the workflow, Then it can publish', () => {
    expect(github(`jobs:\n  release:\n    permissions:\n      contents: write\n      id-token: write\n${release}`)).toEqual([])
    expect(github(`permissions:\n  id-token: write\njobs:\n  release:\n${release}`)).toEqual([])
    expect(github(`permissions: write-all\njobs:\n  release:\n${release}`)).toEqual([])
  })

  it('When a GitHub job has no id-token: write, Then it is listed', () => {
    expect(github(`jobs:\n  release:\n${release}`)).toEqual(['release'])
    expect(github(`jobs:\n  release:\n    permissions:\n      contents: write\n${release}`)).toEqual(['release'])
    expect(github(`permissions:\n  id-token: write\njobs:\n  release:\n    permissions: read-all\n${release}`)).toEqual(['release'])
  })

  it('When a GitLab job has NPM_ID_TOKEN, in its id_tokens or the default ones, Then it can publish', () => {
    expect(gitlab('release:\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\n  script: [relizy release]\n')).toEqual([])
    expect(gitlab('default:\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\nrelease:\n  script: [relizy release]\n')).toEqual([])
    expect(gitlab('.oidc:\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\nrelease:\n  extends: .oidc\n  script: [relizy release]\n')).toEqual([])
  })

  it('When a reusable workflow has no permissions, Then it gets the ones of its caller', () => {
    expect(github(`on:\n  workflow_call:\njobs:\n  release:\n${release}`)).toEqual([])
    expect(github(`on: [workflow_call]\njobs:\n  release:\n${release}`)).toEqual([])
    expect(github(`on:\n  workflow_call:\njobs:\n  release:\n    permissions:\n      contents: write\n${release}`)).toEqual(['release'])
  })

  it('When the id_tokens of a GitLab job are a reference, or the file includes templates relizy cannot read, Then it is not listed', () => {
    expect(gitlab('.oidc:\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\nrelease:\n  id_tokens: !reference [.oidc, id_tokens]\n  script: [relizy release]\n')).toEqual([])
    expect(gitlab('include:\n  - project: acme/ci-templates\n    file: npm.yml\nrelease:\n  extends: .npm-oidc\n  script: [relizy release]\n')).toEqual([])
  })

  it('When a GitLab job replaces or does not inherit the default id_tokens, Then it is listed', () => {
    const defaults = 'default:\n  id_tokens:\n    NPM_ID_TOKEN:\n      aud: npm:registry.npmjs.org\n'
    expect(gitlab(`${defaults}release:\n  id_tokens:\n    OTHER_TOKEN:\n      aud: other\n  script: [relizy release]\n`)).toEqual(['release'])
    expect(gitlab(`${defaults}release:\n  inherit:\n    default: false\n  script: [relizy release]\n`)).toEqual(['release'])
    expect(gitlab(`${defaults}release:\n  inherit:\n    default: [image]\n  script: [relizy release]\n`)).toEqual(['release'])
    expect(gitlab(`${defaults}release:\n  inherit:\n    default: [id_tokens]\n  script: [relizy release]\n`)).toEqual([])
  })

  it('When the job is the one of the release component, Then the component gives the ID token', () => {
    expect(gitlab('include:\n  - component: gitlab.com/relizy/relizy/release@2\n')).toEqual([])
  })

  it('When a GitLab job has no NPM_ID_TOKEN, Then it is listed', () => {
    expect(gitlab('release:\n  id_tokens:\n    OTHER_TOKEN:\n      aud: other\n  script: [relizy release]\n')).toEqual(['release'])
  })

  it('When the file does not publish or cannot be read, Then nothing is listed', () => {
    expect(github('jobs:\n  test:\n    steps:\n      - run: pnpm test\n')).toEqual([])
    expect(github('jobs: [')).toEqual([])
  })
})
