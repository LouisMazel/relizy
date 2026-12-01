import type { GitCommit } from '../../types'
import { parseEntries } from '../ai/entries'

const config = {
  changelog: { includeCommitBody: true },
} as Parameters<typeof parseEntries>[0]['config']

function parse(message: string, summary: string, points: string[] = []) {
  const line = {
    description: message,
    message,
    body: '',
    type: 'fix',
    authors: [],
    references: [],
  } as unknown as GitCommit
  const pointElements = points.map(point => `<point>${point}</point>`).join('')
  const output = `<change id="1"><summary>${summary}</summary>${pointElements}</change>`

  return parseEntries({
    output,
    prompt: '',
    lines: [line],
    config,
  }).get(line)
}

describe('Given the text the AI writes for a change', () => {
  it.each([
    ['The page, `https://x.dev/~/a`, instead of b', 'The page instead of b'],
    ['The page, https://x.dev/a, is used', 'The page is used'],
    ['The page (https://x.dev) is used', 'The page is used'],
    ['The page (`https://x.dev`)', 'The page'],
    ['The link is the new page, https://x.dev/a.', 'The link is the new page'],
    ['See [the docs](https://x.dev)', 'See the docs'],
    ['No link, only text', 'No link, only text'],
  ])('When it gives aside a URL the author did not write: %s, Then it goes without a hole', (summary, expected) => {
    expect(parse('a change', summary)?.summary).toBe(expected)
  })

  it.each([
    'Now points to https://x.dev/a.',
    'Use `https://x.dev` now',
    'Use <https://x.dev> now',
    '[`https://x.dev`](https://x.dev) is used',
    'From https://a.dev, to https://b.dev instead',
  ])('When the sentence needs it: %s, Then the raw line is kept', (summary) => {
    expect(parse('a change', summary)).toBeUndefined()
  })

  it('When a point needs it, Then only this point is left out', () => {
    expect(parse('a change', 'A summary', ['Points to https://x.dev', 'Another point'])).toEqual({
      summary: 'A summary',
      points: ['Another point'],
    })
  })

  it.each([
    'Reads https://ok.dev/a, then b',
    'Reads b, see https://ok.dev/a. And c',
    'The page, `https://ok.dev/a`, is used',
    'Reads (https://ok.dev/a)',
    'Use <https://ok.dev/a> now',
    'See [the docs](https://ok.dev/a)',
  ])('When the author wrote the URL: %s, Then it stays, whatever the punctuation after it', (summary) => {
    expect(parse('read https://ok.dev/a', summary)?.summary).toBe(summary)
  })
})
