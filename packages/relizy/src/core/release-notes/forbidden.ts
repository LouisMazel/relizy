/** A term of `releaseNotes.forbidden` found in a text */
export interface ForbiddenTerm {
  /** What the text says: `Codename` */
  text: string
  /** The term of the config: `codename`, `/\bJIRA-\d+\b/` */
  term: string
  /** From 1 */
  line: number
}

/** The position of a whole word, whatever its case and its alphabet, even cut by a line break */
function searchWord(text: string, word: string): { index: number, length: number } | undefined {
  const pattern = word.trim().replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`).replaceAll(/\s+/g, String.raw`\s+`)
  const match = new RegExp(String.raw`(?<![\p{L}\p{N}_])${pattern}(?![\p{L}\p{N}_])`, 'iu').exec(text)

  return match
    ? { index: match.index, length: match[0].length }
    : undefined
}

/** `search()` and not `test()`: a regular expression with the `g` flag keeps a position between two tests */
function searchPattern(text: string, pattern: RegExp): { index: number, length: number } | undefined {
  const index = text.search(pattern)
  if (index === -1) {
    return undefined
  }

  const [match = ''] = new RegExp(pattern.source, pattern.flags.replaceAll(/[gy]/g, '')).exec(text) ?? []
  return { index, length: match.length }
}

/** The forbidden terms of a text, the first place of each one */
export function findForbiddenTerms(text: string, terms: (string | RegExp)[]): ForbiddenTerm[] {
  return terms.flatMap((term) => {
    const found = typeof term === 'string'
      ? searchWord(text, term)
      : searchPattern(text, term)

    return found
      ? [
          {
            text: text.slice(found.index, found.index + found.length),
            term: String(term),
            line: text.slice(0, found.index).split('\n').length,
          },
        ]
      : []
  })
}
