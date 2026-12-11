import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockConfig } from '../../../tests/mocks'
import { readChangelogSection } from '../changelog-section'

describe('Given the entry of a version in a CHANGELOG.md', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'relizy-section-'))
  })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  function read(content: string, tag = 'v1.1.0', changelogTitle?: string) {
    writeFileSync(join(directory, 'CHANGELOG.md'), content)
    const config = createMockConfig({})
    config.templates = { ...config.templates, changelogTitle: changelogTitle as any }
    return readChangelogSection({ directory, tag, config })
  }

  const entry = (title: string, body: string) => `## ${title}\n\n[compare changes](https://github.com/acme/app/compare/a...b)\n\n${body}\n\n### ❤️ Contributors\n\n- Jane\n`

  it('When it is found, Then gives its changes, without the title, the compare link and the contributors', () => {
    expect(read(`# Changelog\n\n${entry('v1.0.0...v1.1.0', '### Features\n\n- A')}\n${entry('v0.9.0...v1.0.0', '### Fixes\n\n- B')}`)).toBe('### Features\n\n- A')
  })

  it('When another entry starts from this version, Then it is not mistaken for it', () => {
    const content = `# Changelog\n\n${entry('v1.1.0...v1.2.0', '- Next')}\n${entry('v1.0.0...v1.1.0', '- This one')}`
    expect(read(content)).toBe('- This one')
    expect(read(content, 'v1.2.0')).toBe('- Next')
  })

  it('When a version starts like another one, Then each has its own', () => {
    const content = `# Changelog\n\n${entry('v1.1.0-beta.10', '- Ten')}\n${entry('v1.1.0-beta.1', '- One')}\n${entry('v1.1.0', '- Stable')}`
    expect(read(content, 'v1.1.0-beta.1', '{{newVersion}}')).toBe('- One')
    expect(read(content, 'v1.1.0', '{{newVersion}}')).toBe('- Stable')
  })

  it('When the title has the day, Then any day matches', () => {
    expect(read(entry('v1.1.0 (2020-01-31)', '- A'), 'v1.1.0', '{{newVersion}} ({{date}})')).toBe('- A')
  })

  it('When the changes have a code block with titles, Then it is kept whole', () => {
    const body = '- A\n\n  ```md\n  ## v1.0.0\n  ```\n\n```md\n## Not an entry\n```\n\n- B'
    expect(read(entry('v1.0.0...v1.1.0', body))).toBe(body)
  })

  it('When the root changelog also gathers independent packages, Then they stay out', () => {
    expect(read(`# Changelog\n\n## v1.0.0...v1.1.0\n\n- A\n\n**Multiple Packages Updated** - 2026-01-01\n\n## b@1.0.0...b@1.1.0\n\n- B\n`)).toBe('- A')
  })

  it('When the file uses Windows line endings, Then it is read', () => {
    expect(read(entry('v1.0.0...v1.1.0', '- A').replaceAll('\n', '\r\n'))).toBe('- A')
  })

  it.each([
    ['the entry is missing', '# Changelog\n', undefined],
    ['the entry is empty', '## v1.0.0...v1.1.0\n', undefined],
    [
      'the title does not tell the version',
      entry('v1.0.0...v1.1.0', '- A'),
      '{{date}}',
    ],
  ])('When %s, Then gives nothing', (_, content, title) => {
    expect(read(content, 'v1.1.0', title)).toBeUndefined()
  })

  it('When there is no file, Then gives nothing', () => {
    expect(readChangelogSection({
      directory,
      tag: 'v1.1.0',
      config: createMockConfig({}),
    })).toBeUndefined()
  })
})
