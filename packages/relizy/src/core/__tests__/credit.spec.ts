import { addCreditLine, addReleaseCredit, formatCommentCredit, formatCredit, formatCreditLineText } from '../credit'

const RELIZY = '<a href="https://relizy.dev"><img src="https://relizy.dev/logo.svg" alt="" width="12" height="12"> relizy</a>'

describe('Given the credit of what relizy publishes', () => {
  it('Then credits relizy, another tool or nobody', () => {
    expect(formatCredit({ credit: true })).toBe(RELIZY)
    expect(formatCredit({
      credit: { name: 'App', url: 'https://app.dev', logo: 'https://app.dev/l.png' },
    }))
      .toBe('<a href="https://app.dev"><img src="https://app.dev/l.png" alt="" width="12" height="12"> App</a>')
    expect(formatCredit({
      credit: { name: 'App', url: 'https://app.dev' },
    })).toBe('<a href="https://app.dev">App</a>')
    expect(formatCredit({ credit: false })).toBeUndefined()
  })

  it('Then escapes what the identity holds', () => {
    expect(formatCredit({
      credit: { name: '<b>&', url: 'https://a.b/?q="><script>' },
    }))
      .toBe('<a href="https://a.b/?q=&quot;&gt;&lt;script&gt;">&lt;b&gt;&amp;</a>')
  })

  it('Then the terminal shows it without HTML, and the other lines as they are', () => {
    expect(formatCreditLineText(`<sub>\`main\` · by ${RELIZY}</sub>`)).toBe('`main` · by relizy (https://relizy.dev)')
    expect(formatCreditLineText('- support `<sub>` and <img src="a">')).toBe('- support `<sub>` and <img src="a">')
  })

  it('Then the terminal shows the name and the URL as they are written in the config', () => {
    const credit = { name: 'Foo & <Co>', url: 'https://a.com?a=1&b="2"' }
    expect(formatCreditLineText(addCreditLine({ credit }, 'notes', 'Released with').split('\n').at(-1)!)).toBe('Released with Foo & <Co> (https://a.com?a=1&b="2")')
  })

  it('Then ends a markdown with its line, left as is without credit', () => {
    expect(addCreditLine({ credit: true }, 'notes\n', 'Released with')).toBe(`notes\n\n<sub>Released with ${RELIZY}</sub>`)
    expect(addCreditLine({ credit: false }, 'notes\n', 'Released with')).toBe('notes\n')
  })

  it('Then ends the notes of a release with a larger one, under a line', () => {
    const notes = addReleaseCredit({ credit: true }, 'notes\n')

    expect(notes).toBe('notes\n\n---\n\nReleased with <a href="https://relizy.dev"><img src="https://relizy.dev/logo.svg" alt="" width="20" height="20" align="absmiddle"> <b>relizy</b></a>')
    expect(formatCreditLineText(notes.split('\n').at(-1)!)).toBe('Released with relizy (https://relizy.dev)')
    expect(addReleaseCredit({
      credit: { name: 'A & <B>', url: 'https://a.dev' },
    }, 'notes')).toBe('notes\n\n---\n\nReleased with <a href="https://a.dev"><b>A &amp; &lt;B&gt;</b></a>')
    expect(addReleaseCredit({ credit: false }, 'notes\n')).toBe('notes\n')
  })

  it.each([
    ['github.com', RELIZY],
    ['gitlab.com', RELIZY],
    [undefined, RELIZY],
    ['gitlab.acme.com', '<a href="https://relizy.dev">relizy</a>'],
    ['github.acme.com', '<a href="https://relizy.dev">relizy</a>'],
  ])('When the comment is on %s, Then the logo of relizy is there when the forge loads it for the readers', (domain, expected) => {
    expect(formatCommentCredit({
      credit: true,
      repo: { domain },
    })).toBe(expected)
  })

  it('When the forge is private, Then the logo of the project stays in its comments, and the one of relizy in its releases', () => {
    const repo = { domain: 'gitlab.acme.com' }

    expect(formatCommentCredit({
      credit: { name: 'App', url: 'https://app.dev', logo: 'https://app.dev/l.png' },
      repo,
    })).toContain('https://app.dev/l.png')
    expect(formatCommentCredit({ credit: false, repo })).toBeUndefined()
    expect(addReleaseCredit({ credit: true, repo }, 'notes')).toContain('logo.svg')
  })
})
