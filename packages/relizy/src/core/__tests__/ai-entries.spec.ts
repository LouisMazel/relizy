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
    ['The page (https://x.dev) is used', 'The page is used'],
    ['The page (`https://x.dev`)', 'The page'],
    ['Use `a` (https://x.dev), then b', 'Use `a`, then b'],
    ['See [the docs](https://x.dev)', 'See the docs'],
    ['See [the docs]( javascript:x )', 'See the docs'],
    ['See [here](javascript:alert(1))', 'See here'],
    ['See [![x](https://x.dev/i.png)](https://x.dev)', 'See x'],
    ['See [a ![b](https://x.dev)](//x.dev) c', 'See a b c'],
    ['` [l](//x.dev/x) ``', '` l ``'],
    ['See [here][1] and array[0][1]', 'See [here][1] and array[0][1]'],
    ['A `List<string>` and @scope/name, see #12 🎉', 'A `List<string>` and @scope/name, see #12 🎉'],
    ['Publishes `relizy@2.5.0` and relizy@2.5.0-beta.7', 'Publishes `relizy@2.5.0` and relizy@2.5.0-beta.7'],
    ['No link, only text', 'No link, only text'],
    ['The `a[0](b)` call, `<a href="x">` and a generic `Map<string, X>`', 'The `a[0](b)` call, `<a href="x">` and a generic `Map<string, X>`'],
    ['When a <b and c = 2 then', 'When a <b and c = 2 then'],
    ['Lists a < b, 3 > 2 and key: value', 'Lists a < b, 3 > 2 and key: value'],
  ])('When the sentence reads well without a URL the author did not write: %s, Then it goes without a hole', (summary, expected) => {
    expect(parse('a change', summary)?.summary).toBe(expected)
  })

  it.each([
    'The page, `https://x.dev/~/a`, instead of b',
    'Now points to https://x.dev/a.',
    'Use `https://x.dev` now',
    'Use <https://x.dev> now',
    '[`https://x.dev`](https://x.dev) is used',
    'Fix `(https://x.dev)` c',
    'Fix b, (https://x.dev), c',
    'See HTTPS://x.dev now',
    'See www.x.dev now',
    'See //x.dev now',
    'Left open []( a',
    'See ftp://x.dev now',
    'Write to mailto:a@x.dev now',
    '[1]: //x.dev',
    'see _https://x.dev_ now',
    'see _www.x.dev_ now',
    'mail a@x.dev now',
    'mail <a@x.dev> now',
    'See [](https://x.dev)',
    '<!-- hidden',
    'See <a href="//x.dev">here</a>',
    'See <img src=//x.dev>',
  ])('When the sentence needs it, or makes a link that cannot be checked: %s, Then the raw line is kept', (summary) => {
    expect(parse('a change', summary)).toBeUndefined()
  })

  it.each([
    'See https://ok.dev/a/b now',
    'See https://ok.dev now',
    'See https://ok.dev/a(evil) now',
    'See https://ok.dev.evil.com now',
    'See <https://ok.dev/a/b>',
  ])('When it only looks like the URL of the author: %s, Then the raw line is kept', (summary) => {
    expect(parse('read https://ok.dev/a', summary)).toBeUndefined()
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
    'See [the docs](https://ok.dev/a), then b',
    'See https://ok.dev/a/',
  ])('When the author wrote the URL: %s, Then it stays, whatever the punctuation after it', (summary) => {
    expect(parse('read https://ok.dev/a', summary)?.summary).toBe(summary)
  })

  it('When a link only looks like the one of the author, Then its label stays', () => {
    expect(parse('read https://ok.dev/a', 'See [here](https://ok.dev/a(b))')?.summary).toBe('See here')
    expect(parse('read https://ok.dev/a', 'See [here](https://ok.dev/a\u00A0@x.dev/y)')?.summary).not.toContain('x.dev')
  })

  it('When the author wrote a markdown link, Then its URL is theirs', () => {
    expect(parse('read [the docs](https://ok.dev/a_(b)), or [it](https://ok.dev/c)', 'See https://ok.dev/c, then b')?.summary).toBe('See https://ok.dev/c, then b')
  })

  it('When it is far too long, Then it is refused right away', () => {
    const start = Date.now()

    expect(parse('a change', '<a'.repeat(50_000))).toBeUndefined()
    expect(parse(`read https://ok.dev/${')'.repeat(50_000)}`, 'A summary')?.summary).toBe('A summary')
    expect(parse('a change', '[a](b)'.repeat(333))).toBeUndefined()
    expect(Date.now() - start).toBeLessThan(2000)
  })

  it('When the message of the author nests thousands of quotes, Then it does not fail', () => {
    expect(parse('> '.repeat(10_000), 'See [a](https://x.dev)')).toBeUndefined()
    expect(parse('> '.repeat(10_000), 'A summary')?.summary).toBe('A summary')
  })

  it('When the author wrote the URL in code, Then it is theirs, with its parentheses', () => {
    expect(parse('run `curl https://ok.dev/A_(b)`', 'See https://ok.dev/A_(b) now')?.summary).toBe('See https://ok.dev/A_(b) now')
  })
})
