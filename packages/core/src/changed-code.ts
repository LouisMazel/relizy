import type { MergedPullRequest } from './pull-requests'
import { Buffer } from 'node:buffer'
import { tryGitSync } from './git-exec'
import { redactSecretsInText } from './redact'

/**
 * The code a commit or a pull request changed, short enough to be read by a
 * model: without the files that explain nothing or may hold secrets.
 */

/** Lockfiles, snapshots, built and generated files, then the files that may hold secrets */
const EXCLUDED_FILES = [
  '**/package-lock.json',
  '**/npm-shrinkwrap.json',
  '**/pnpm-lock.yaml',
  '**/yarn.lock',
  '**/bun.lock',
  '**/bun.lockb',
  '**/deno.lock',
  '**/Cargo.lock',
  '**/composer.lock',
  '**/Gemfile.lock',
  '**/poetry.lock',
  '**/uv.lock',
  '**/go.sum',
  '**/CHANGELOG.md',
  '**/*.snap',
  '**/__snapshots__/**',
  '**/*.min.*',
  '**/*.map',
  '**/*.generated.*',
  '**/*.svg',
  '**/dist/**',
  '**/.env*',
  '**/.npmrc',
  '**/.yarnrc*',
  '**/.netrc',
  '**/*.pem',
  '**/*.key',
  '**/*.p8',
  '**/*.p12',
  '**/*.pfx',
  '**/*.jks',
  '**/*.keystore',
  '**/*.crt',
  '**/*.cer',
  '**/id_rsa*',
  '**/id_ed25519*',
  '**/id_ecdsa*',
]

/** Plain diff: the settings of the repository or of the user change nothing, and run nothing */
const DIFF_OPTIONS = [
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--find-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
]

/** The code changed, see `readChangedCode()` */
export interface ChangedCode {
  /** The files changed, without the excluded and the binary ones */
  files: string[]
  /** The diff of the files that fit in the maximum size, secrets masked; empty when none fits */
  diff: string
  /** The files whose diff does not fit */
  omitted: string[]
}

/** The commits of a pull request, the ones of the pull requests merged into its branch included */
function getMergedCommitCount(mergeHash: string, cwd: string): number {
  return Number(tryGitSync(['rev-list', '--count', `${mergeHash}^1..${mergeHash}^2`], { cwd }))
}

/** A pull request is diffed at once, unless others were merged into its branch: their code is not its own */
function getDiffCommand({ commits, pullRequest, cwd }: { commits: string[], pullRequest?: MergedPullRequest, cwd: string }): string[] | undefined {
  if (pullRequest?.mergeHash && getMergedCommitCount(pullRequest.mergeHash, cwd) === pullRequest.hashes.length) {
    return ['diff', ...DIFF_OPTIONS, `${pullRequest.mergeHash}^1...${pullRequest.mergeHash}^2`]
  }

  return commits.length > 0
    ? [
        'log',
        '--no-walk=unsorted',
        '--no-merges',
        '--patch',
        '--format=',
        ...DIFF_OPTIONS,
        ...commits,
      ]
    : undefined
}

function getFilePath(fileDiff: string): string | undefined {
  // Before the first hunk: a changed line can look like a header
  const header = fileDiff.split(/^@@ /m, 1)[0]!

  return /^\+\+\+ b\/(.+?)\t?$/m.exec(header)?.[1]
    ?? /^--- a\/(.+?)\t?$/m.exec(header)?.[1]
    ?? /^rename to (.+)$/m.exec(header)?.[1]
}

/**
 * The code a commit or a pull request changed, to explain it to a model. A pull
 * request gives its final diff, not the back and forth between its commits.
 * Lockfiles, snapshots, built and generated files, SVG, env files, keys and
 * certificates are left out, and the known formats of secrets are masked: it
 * lowers the odds of reading a secret, it does not remove them.
 *
 * @param options - What to read
 * @param options.commits - Full hashes of the commits
 * @param options.pullRequest - The pull request of the commits, see `getMergedPullRequests()`
 * @param options.cwd - Root of the repository
 * @param options.path - Only the files under this directory, or these directories (relative to `cwd`), every file by default
 * @param options.exclude - Globs of the files to leave out (relative to `cwd`), added to the default ones
 * @param options.maxSize - Maximum size of the diff, in bytes: the smallest files that fit are kept
 * @returns The files and their diff; undefined when git cannot read them or nothing is left
 * @example
 * ```ts
 * readChangedCode({ commits: ['a1b2c3d...'], cwd, exclude: ['src/generated/**'], maxSize: 20_000 })
 * // { files: ['src/auth.ts'], diff: 'diff --git a/src/auth.ts b/src/auth.ts\n...', omitted: [] }
 * ```
 */
export function readChangedCode({ commits, pullRequest, cwd, path, exclude = [], maxSize }: {
  commits: string[]
  pullRequest?: MergedPullRequest
  cwd: string
  path?: string | string[]
  exclude?: string[]
  maxSize: number
}): ChangedCode | undefined {
  const command = getDiffCommand({ commits, pullRequest, cwd })
  if (!command) {
    return undefined
  }

  const paths = [path ?? []].flat()
  const output = tryGitSync([
    '--no-pager',
    '-c',
    'core.quotePath=false',
    ...command,
    '--',
    ...(paths.length > 0
      ? paths.map(directory => `:(literal)${directory}`)
      : ['.']),
    ...[
      ...EXCLUDED_FILES,
      ...exclude,
    ].map(pattern => `:(exclude,glob,icase)${pattern}`),
  ], { cwd, trim: false })

  // The same file can be in several commits
  const entries = (output ?? '').split(/^(?=diff --git )/m).flatMap((fileDiff, index) => {
    const file = getFilePath(fileDiff)
    const diff = redactSecretsInText(fileDiff.trimEnd())

    return file
      ? [
          {
            index,
            file,
            diff,
            size: Buffer.byteLength(diff) + 1,
          },
        ]
      : []
  })
  if (entries.length === 0) {
    return undefined
  }

  const kept = new Set<number>()
  let size = 0
  for (const entry of entries.toSorted((a, b) => a.size - b.size)) {
    if (size + entry.size > maxSize) {
      break
    }
    size += entry.size
    kept.add(entry.index)
  }

  return {
    files: [
      ...new Set(entries.map(({ file }) => file)),
    ],
    diff: entries.filter(({ index }) => kept.has(index)).map(({ diff }) => diff).join('\n'),
    omitted: [
      ...new Set(entries.filter(({ index }) => !kept.has(index)).map(({ file }) => file)),
    ],
  }
}
