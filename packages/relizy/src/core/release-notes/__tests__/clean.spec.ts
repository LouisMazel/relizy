import { describe, expect, it } from 'vitest'
import { removeCredits, removeReferences, removeTitleReferences } from '../clean'
import { findForbiddenTerms } from '../forbidden'
import { removeHeader } from '../render'

const repo = { provider: 'github', domain: 'github.com', repo: 'acme/app' } as const

describe('Given the text of a change', () => {
  it.each([
    ['Add a menu (#12)', 'Add a menu'],
    ['Add a menu (#12, a1b2c3d)', 'Add a menu'],
    ['Add a menu ([#12](https://github.com/acme/app/pull/12))', 'Add a menu'],
    ['See [the guide](https://github.com/acme/app/blob/main/a.md) first', 'See the guide first'],
    ['See [the docs](https://acme.dev/docs) first', 'See [the docs](https://acme.dev/docs) first'],
    ['See [the fix][1]\n\n[1]: https://github.com/acme/app/pull/3', 'See the fix'],
    ['Text\n\nCloses #12', 'Text'],
    ['Text\n\nFixes: #12, #13', 'Text'],
    ['Text https://github.com/acme/app/pull/12', 'Text'],
    ['Text https://github.com/acme/app-pro/pull/12', 'Text https://github.com/acme/app-pro/pull/12'],
    ['Use `(#12)` and `#fff`', 'Use `(#12)` and `#fff`'],
    ['```sh\ngit log # Closes #12\nopen https://github.com/acme/app\n```', '```sh\ngit log # Closes #12\nopen https://github.com/acme/app\n```'],
    ['Text\n\nFixes #12 and #13', 'Text'],
    ['Text\n\n- see #12\n- Fixes #13\n- faster', 'Text\n\n- faster'],
    ['Text\n\nCloses #3, closes #4', 'Text'],
    ['Text\n\nResolves #10, resolves #123, resolves acme/other#100', 'Text'],
    ['Text\n\nCloses https://github.com/acme/app/issues/3, closes https://github.com/acme/app/issues/4', 'Text'],
    ['Text (closes #12, closes #13)', 'Text'],
    ['Text\n\nFixes #12, see the guide', 'Text\n\nFixes #12, see the guide'],
    ['See #4\nfor the details', 'See #4\nfor the details'],
    ['closes #4\ncloses #5\nFaster', 'Faster'],
    ['Up to 1234567 lines (1234567)', 'Up to 1234567 lines (1234567)'],
    ['The menu (now faster) opens', 'The menu (now faster) opens'],
  ])('When it is %j, Then it becomes %j', (text, expected) => {
    expect(removeReferences(text, repo)).toBe(expected)
  })
})

describe('Given forbidden terms', () => {
  it('When a term is found, Then gives its text and its line, twice the same with the g flag', () => {
    const terms = [/JIRA-\d+/g, 'c++']
    for (let run = 0; run < 2; run++) {
      expect(findForbiddenTerms('a\nJIRA-1 in C++', terms)).toEqual([
        { text: 'JIRA-1', term: String(terms[0]), line: 2 },
        { text: 'C++', term: 'c++', line: 2 },
      ])
    }
  })
})

it('When a forbidden term is cut by a line break, Then it is found', () => {
  expect(findForbiddenTerms('for Project\nAtlas users', ['project atlas'])).toMatchObject([{ text: 'Project\nAtlas', line: 1 }])
})

it.each([
  ['add export, closes #12', 'add export'],
  ['add export - fixes #12, #13', 'add export'],
  ['add export, closes #12, closes #13', 'add export'],
  ['add export, closes https://github.com/acme/app/issues/3', 'add export'],
  ['add export, see https://acme.dev/docs', 'add export, see https://acme.dev/docs'],
  ['add export (#12)', 'add export'],
  ['crash of #13', 'crash of #13'],
  ['add a hot-fix #13', 'add a hot-fix #13'],
])('When a title is %j, Then it becomes %j', (title, expected) => {
  expect(removeTitleReferences(title, repo)).toBe(expected)
})

it('When a squash merge separates the credits, Then the separator goes with them', () => {
  expect(removeCredits('* One\n\n---------\n\nCo-authored-by: Bob <bob@acme.dev>\n').trim()).toBe('* One')
  expect(removeCredits('One\n\n---\n\nTwo')).toBe('One\n\n---\n\nTwo')
})

it('When people are credited in the middle of a body, Then their addresses are removed', () => {
  expect(removeCredits('One\n\nCo-authored-by: Bob <bob@acme.dev>\nReviewed-by: Al <al@acme.dev>\n\nTwo')).toBe('One\n\n\nTwo')
  const code = '```text\nSigned-off-by: Al <al@acme.dev>\n```'
  expect(removeCredits(code)).toBe(code)
})

describe('Given a note file', () => {
  it.each([
    '# 1.0.0 - 2026-01-01\n\n## New\n\n- A\n',
    '---\nversion: 1.0.0\n---\n\n## New\n\n- A\n',
    '## New\n\n- A\n',
  ])('When its header is removed, Then only the sections stay', (content) => {
    expect(removeHeader(content)).toBe('## New\n\n- A')
  })
})
