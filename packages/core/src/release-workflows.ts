import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseYAML } from 'confbox'
import fastGlob from 'fast-glob'

/**
 * The jobs of a CI file that publish with relizy. What may publish counts: a
 * job is only left out when its file says that it never does (another command
 * of relizy, a `--dry-run` out of any condition).
 */

/** A job of a CI file, with its environment */
export interface ReleaseJob {
  name: string
  environment?: string
}

/** The jobs of a CI file */
export interface CiFileJobs {
  /** Runs `relizy release` or `relizy publish`, in a job or a component */
  publishes: boolean
  /** The jobs that publish, every job of the file when none does */
  jobs: ReleaseJob[]
}

type YamlObject = Record<string, unknown>

/** The relizy action, with its sub-paths */
const RELIZY_ACTION = /^relizy\/action(?=[@/]|$)/i

/** Any action or reusable workflow of a relizy repository or file: `LouisMazel/relizy@v2`, a fork */
const RELIZY_PATH = /\/relizy/i

/** The release component of the CI/CD catalog (`gitlab.com/relizy/relizy/release@2`, a mirror), and its former address */
const RELEASE_COMPONENT = /(?:^|\/)(?:relizy|gitlab-component)\/release(?:@|$)/

/** The job of the release component */
const RELEASE_COMPONENT_JOB = 'release'

const PUBLISH_COMMAND = /relizy(?:@\S+)?\s+(?:release|publish)(?![\w-])/

/** The expressions of GitHub, GitLab and the shell: what they hold may not be run */
const EXPRESSIONS = [
  /\$\{\{(?:(?!\$\{\{|\}\})[\s\S])*\}\}/g,
  /\$\[\[(?:(?!\$\[\[|\]\])[\s\S])*\]\]/g,
  /\$\{[^{}]*\}/g,
]

/** The tag of GitLab that reuses the keys of another job: read as a list starting with this marker */
const REFERENCE = '__relizy_reference__'

/** Keys of `.gitlab-ci.yml` that are not jobs */
const GITLAB_KEYWORDS = new Set([
  'stages',
  'variables',
  'include',
  'default',
  'workflow',
  'image',
  'services',
  'cache',
  'before_script',
  'after_script',
  'spec',
])

function isObject(value: unknown): value is YamlObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asList(value: unknown): unknown[] {
  if (value === undefined || value === null) {
    return []
  }
  return Array.isArray(value)
    ? value
    : [value]
}

function usesRelizy(uses: string): boolean {
  return RELIZY_ACTION.test(uses) || RELIZY_PATH.test(uses)
}

function withoutExpressions(text: string): string {
  return EXPRESSIONS.reduce((result, expression) => result.replaceAll(expression, ' '), text)
}

function isDryRun(args: unknown): boolean {
  return typeof args === 'string' && /(?:^|[\s"'])--dry-run(?![\w-])/.test(withoutExpressions(args))
}

/** A script with a command that publishes: each command is judged alone */
function scriptPublishes(script: string): boolean {
  return withoutExpressions(script)
    .replaceAll(/\\\r?\n/g, ' ')
    .split(/\r?\n|&&|\|\||[;|]/)
    .map(command => command.replace(/(?:^|\s)#.*$/, ''))
    .some(command => PUBLISH_COMMAND.test(command) && !isDryRun(command))
}

/** The inputs of the relizy action: see the `action.yml` of `integrations/github-action` */
function actionPublishes(inputs: YamlObject): boolean {
  const { command, args } = inputs
  if (String(inputs['merge-preview']) === 'true' || isDryRun(args)) {
    return false
  }

  // `release` by default, and an expression may give it
  return typeof command !== 'string' || command.includes('${{') || ['', 'release', 'publish'].includes(command.trim())
}

/** Every text of a value, the references of GitLab followed */
function getTexts(value: unknown, root: YamlObject, depth = 0): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (depth > 10) {
    return []
  }
  if (Array.isArray(value)) {
    return value[0] === REFERENCE
      ? getTexts(value.slice(1).reduce<unknown>((target, key) => isObject(target)
          ? target[String(key)]
          : undefined, root), root, depth + 1)
      : value.flatMap(item => getTexts(item, root, depth + 1))
  }
  return isObject(value)
    ? Object.values(value).flatMap(item => getTexts(item, root, depth + 1))
    : []
}

function readEnvironment(job: YamlObject): string | undefined {
  const { environment } = job
  const name = isObject(environment)
    ? environment.name
    : environment
  return typeof name === 'string'
    ? name
    : undefined
}

function toReleaseJob(name: string, job: YamlObject): ReleaseJob {
  const environment = readEnvironment(job)
  return environment
    ? { name, environment }
    : { name }
}

function githubStepPublishes(step: unknown, root: YamlObject): boolean {
  if (!isObject(step)) {
    return false
  }
  if (typeof step.uses === 'string' && usesRelizy(step.uses)) {
    return actionPublishes(isObject(step.with)
      ? step.with
      : {})
  }

  // Not the name of the step: the command may be given to another action (a retry...)
  return [step.run, step.with, step.env].flatMap(value => getTexts(value, root)).some(scriptPublishes)
}

function githubJobPublishes(job: YamlObject, root: YamlObject): boolean {
  if (typeof job.uses === 'string') {
    // A reusable workflow: its inputs are its own
    return usesRelizy(job.uses) || getTexts(job.with, root).some(scriptPublishes)
  }
  return asList(job.steps).some(step => githubStepPublishes(step, root)) || getTexts(job.env, root).some(scriptPublishes)
}

function getGithubJobs(root: YamlObject): { name: string, job: YamlObject, publishes: boolean }[] {
  return Object.entries(isObject(root.jobs)
    ? root.jobs
    : {})
    .filter((entry): entry is [string, YamlObject] => isObject(entry[1]))
    .map(([name, job]) => ({
      name,
      job,
      publishes: githubJobPublishes(job, root),
    }))
}

/** A job of GitLab with the keys it gets from `extends` and the merged anchors */
function resolveGitlabJob(job: YamlObject, root: YamlObject, depth = 0): YamlObject {
  if (depth > 10) {
    return job
  }
  const parents = [
    ...asList(job.extends).map(name => root[String(name)]),
    ...asList(job['<<']).toReversed(),
  ].filter(isObject)
  return Object.assign({}, ...parents.map(parent => resolveGitlabJob(parent, root, depth + 1)), job)
}

function gitlabJobPublishes(job: YamlObject, root: YamlObject): boolean {
  return Object.entries(job)
    // What the merged anchors give is already in the job, unless it replaces it
    .filter(([key]) => key !== '<<')
    .flatMap(([, value]) => getTexts(value, root))
    .some(scriptPublishes)
}

function includesReleaseComponent(root: YamlObject): boolean {
  return asList(root.include).some(include => isObject(include)
    && typeof include.component === 'string'
    && RELEASE_COMPONENT.test(include.component)
    && !(isObject(include.inputs) && isDryRun(include.inputs.args)))
}

function getGitlabJobs(root: YamlObject, { hidden }: { hidden: boolean }): { name: string, job: YamlObject, publishes: boolean }[] {
  const component = includesReleaseComponent(root)
  const jobs = Object.entries(root)
    .filter((entry): entry is [string, YamlObject] => !GITLAB_KEYWORDS.has(entry[0]) && (hidden || !entry[0].startsWith('.')) && isObject(entry[1]))
    .map(([name, keys]) => {
      const job = resolveGitlabJob(keys, root)
      return { name, job, publishes: (component && name === RELEASE_COMPONENT_JOB) || gitlabJobPublishes(job, root) }
    })

  // The project may only include the component, or change some keys of its job
  return component && !jobs.some(job => job.name === RELEASE_COMPONENT_JOB)
    ? [
        { name: RELEASE_COMPONENT_JOB, job: {}, publishes: true },
        ...jobs,
      ]
    : jobs
}

function parseCiFile(content: string): YamlObject | undefined {
  try {
    // The spec header of a component file is separated by `---`: only the jobs part is read
    const document = content.split(/^---\s*$/m).findLast(part => part.trim()) ?? ''
    const parsed: unknown = parseYAML(document.replaceAll(/!reference\s*\[/g, `[${REFERENCE}, `))
    return isObject(parsed)
      ? parsed
      : undefined
  }
  catch {
    return undefined
  }
}

function readIncludedFile(path: string): YamlObject | undefined {
  try {
    return parseCiFile(readFileSync(path, 'utf8'))
  }
  catch {
    return undefined
  }
}

/** The files of the project a GitLab CI file includes (`local`), as paths relative to its root */
function getLocalIncludes(root: YamlObject, cwd: string): string[] {
  return asList(root.include)
    .map(include => isObject(include)
      ? include.local
      : include)
    .filter((path): path is string => typeof path === 'string')
    .flatMap(path => fastGlob.sync(path.replace(/^\/+/, ''), { cwd, dot: true }).sort())
    .filter(path => !path.startsWith('..'))
}

/** A GitLab CI file with its local includes: its own keys come over theirs */
function readWithIncludes(root: YamlObject, cwd: string, seen: Set<string>): YamlObject {
  const merged: YamlObject = {}
  const add = (file: YamlObject) => {
    for (const [key, value] of Object.entries(file)) {
      const current = merged[key]
      if (key === 'include') {
        merged[key] = [
          ...asList(current),
          ...asList(value),
        ]
      }
      else {
        merged[key] = isObject(current) && isObject(value)
          ? {
              ...current,
              ...value,
            }
          : value
      }
    }
  }

  for (const path of getLocalIncludes(root, cwd).filter(file => !seen.has(file))) {
    seen.add(path)
    const included = readIncludedFile(join(cwd, path))
    if (included) {
      add(readWithIncludes(included, cwd, seen))
    }
  }
  add(root)
  return merged
}

/** A file that cannot be parsed: only its text tells what it runs */
function textPublishes(code: string): boolean {
  return scriptPublishes(code)
    || /uses"?:\s*["']?(?:relizy\/action[/@]|[^\s"']*\/relizy)/i.test(code)
    || /component"?:\s*\S*\/(?:relizy|gitlab-component)\/release@/.test(code)
}

/**
 * The jobs of a CI file that publish with relizy (`relizy release` or `relizy publish`, the relizy action or
 * component), unless the file says that they never do (another command, `--dry-run`). Never throws: a file that
 * cannot be parsed is judged from its text, without its jobs.
 *
 * @param options - The file
 * @param options.provider - The CI provider of the file
 * @param options.code - The content of the file, without its comment lines
 * @param options.cwd - The root of the project, to read the local files a GitLab CI file includes with it. Without it, the file is read alone: its hidden jobs count, another file may extend them
 * @returns Whether it publishes, and its jobs
 * @example
 * ```ts
 * readCiFileJobs({ provider: 'github', code: 'jobs: { release: { environment: npm, steps: [{ uses: relizy/action@v2 }] } }' })
 * // { publishes: true, jobs: [{ name: 'release', environment: 'npm' }] }
 * ```
 */
export function readCiFileJobs({ provider, code, cwd }: { provider: 'github' | 'gitlab', code: string, cwd?: string }): CiFileJobs {
  const root = parseCiFile(code)
  if (!root) {
    return {
      publishes: textPublishes(code),
      jobs: [],
    }
  }

  const jobs = provider === 'github'
    ? getGithubJobs(root)
    : getGitlabJobs(cwd === undefined
        ? root
        : readWithIncludes(root, cwd, new Set()), { hidden: cwd === undefined })
  const publishing = jobs.filter(job => job.publishes)

  return {
    publishes: publishing.length > 0,
    jobs: (publishing.length > 0
      ? publishing
      : jobs).map(({ name, job }) => toReleaseJob(name, job)),
  }
}
