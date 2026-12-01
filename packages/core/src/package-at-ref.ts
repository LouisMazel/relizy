import { cachedGitRead } from './git-cache'
import { tryGitSync } from './git-exec'

/** The `package.json` of a package at a ref */
export interface PackageAtRef {
  /** Its content, as it was */
  content: string
  /** The version it had */
  version?: string
}

function parsePackageJson(content: string | undefined, name: string): PackageAtRef | undefined {
  if (content === undefined) {
    return undefined
  }

  try {
    const json = JSON.parse(content) as { name?: unknown, version?: unknown }

    return json.name === name
      ? {
          content,
          version: typeof json.version === 'string'
            ? json.version
            : undefined,
        }
      : undefined
  }
  catch {
    return undefined
  }
}

/**
 * The `package.json` a package had at a ref, wherever its directory was then:
 * a package can have moved since, on a branch or through a merge, without a
 * rename in its history. Undefined when it was not there, or when several
 * directories have this name (a fixture): nothing tells which one it is.
 */
export function readPackageAtRef({ name, ref, cwd }: { name: string, ref: string, cwd: string }): PackageAtRef | undefined {
  // POSIX classes, the name as it is written in JSON, its special characters escaped
  const escapedName = name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
  const pattern = `"name"[[:space:]]*:[[:space:]]*"${escapedName}"`
  const files = cachedGitRead({
    key: ['grep-package', ref, name],
    cwd,
    read: () => tryGitSync([
      'grep',
      '-l',
      '-E',
      '--full-name',
      pattern,
      ref,
      '--',
      ':(top,glob)**/package.json',
    ], { cwd }) ?? '',
  })

  const packages = files.split('\n').filter(Boolean).flatMap((file) => {
    const content = cachedGitRead({
      key: ['show', file],
      cwd,
      read: () => tryGitSync(['show', file], { cwd }) ?? '',
    })

    return parsePackageJson(content, name) ?? []
  })

  return packages.length === 1
    ? packages[0]
    : undefined
}
