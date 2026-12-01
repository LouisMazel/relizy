import { addCreditLine, formatCredit, formatCreditLineText } from '../credit'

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
})
