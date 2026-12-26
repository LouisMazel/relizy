import { afterEach, describe, expect, it, vi } from 'vitest'
import { addCoAuthorToBody, addCoAuthorToMessage, getCoAuthorTrailer } from '../co-author'

const TRAILER = 'Co-authored-by: relizy[bot] <noreply@relizy.dev>'
const config = {
  coAuthor: true,
  cwd: process.cwd(),
}

describe('Given the co-author of the commits of relizy', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('Then there is none when it is turned off or already the author', () => {
    expect(getCoAuthorTrailer({ ...config, coAuthor: false })).toBeUndefined()
    vi.stubEnv('GIT_AUTHOR_NAME', 'relizy[bot]')
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'noreply@relizy.dev')
    expect(getCoAuthorTrailer(config)).toBeUndefined()
    expect(getCoAuthorTrailer({
      ...config,
      coAuthor: { name: 'app', email: 'a@b.c' },
    })).toBe('Co-authored-by: app <a@b.c>')
  })

  it.each([
    [undefined, TRAILER],
    ['', TRAILER],
    ['text', `text\n\n${TRAILER}`],
    ['text\n\nSigned-off-by: A <a@b.c>', `text\n\nSigned-off-by: A <a@b.c>\n${TRAILER}`],
    ['text\n\nBody: a\n  continued', `text\n\nBody: a\n  continued\n${TRAILER}`],
    ['text\n\n- a\n- b', `text\n\n- a\n- b\n\n${TRAILER}`],
    ['co-authored-by: relizy[bot] <noreply@relizy.dev>', 'co-authored-by: relizy[bot] <noreply@relizy.dev>'],
  ])('When the body is %j, Then the trailer is in its last paragraph', (body, expected) => {
    expect(addCoAuthorToBody(config, body)).toBe(expected)
  })

  it.each([
    ['sync: develop', `sync: develop\n\n${TRAILER}`],
    ['title\nline', `title\n\nline\n\n${TRAILER}`],
    ['title\n\nbody', `title\n\nbody\n\n${TRAILER}`],
  ])('When the message is %j, Then the title stays alone on its paragraph', (message, expected) => {
    expect(addCoAuthorToMessage(config, message)).toBe(expected)
  })

  it('When it is turned off, Then the message is left as is', () => {
    expect(addCoAuthorToMessage({ ...config, coAuthor: false }, 'title\nline')).toBe('title\nline')
  })
})
