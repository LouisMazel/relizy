import micromatch from 'micromatch'

/** True when the name of a package is one of the names or globs (`@acme/*`). `*` is every package, the scoped ones included. */
export function matchesPackageName(name: string, patterns: string[]): boolean {
  return patterns.includes('*') || micromatch.isMatch(name, patterns)
}
