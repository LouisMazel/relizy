import type { SlackReleaseSection } from '../../types'
import type { TeamsCardSection } from '../teams'
import { Buffer } from 'node:buffer'
import { formatSlackMessage, postReleaseToSlack } from '../slack'
import { SLACK_MAX_BLOCKS, SLACK_RICH_TEXT_MESSAGE_MAX_LENGTH } from '../slack-markdown'
import { fitTeamsCard, postReleaseToTeams, TEAMS_MAX_PAYLOAD_BYTES } from '../teams'

const postMessage = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true }))

vi.mock('@slack/web-api', () => ({
  WebClient: class {
    chat = { postMessage }
  },
}))
vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}))

const APP = { name: 'App', url: 'https://app.dev', logo: 'https://app.dev/l.svg' }
const variables = { releaseTitle: 'app 1.1.0', releaseUrl: 'https://r.dev', changelogUrl: '' } as any
const contextsOf = (blocks: any[]) => blocks.filter(block => block.type === 'context')

describe('Given the credit of the Slack message', () => {
  it.each([
    [true, 'Released with <https://relizy.dev|relizy>'],
    [APP, 'Released with <https://app.dev|App>'],
    [
      { name: 'A & <B>', url: 'https://a.dev/?x=a|b' },
      'Released with <https://a.dev/?x=a%7Cb|A &amp; &lt;B&gt;>',
    ],
  ])('When credit is %j, Then it is the last line of the message', (credit, text) => {
    for (const changelogFormat of ['summary', 'full'] as const) {
      const blocks = formatSlackMessage({
        variables,
        changelog: '- a change',
        changelogFormat,
        credit,
      })

      expect(blocks.at(-1)).toEqual({
        type: 'context',
        elements: [
          { type: 'mrkdwn', text },
        ],
      })
    }
  })

  it('When it is off, or the message is a template, Then there is none', () => {
    expect(contextsOf(formatSlackMessage({ variables, changelog: '- a', credit: false }))).toEqual([])
    expect(contextsOf(formatSlackMessage({ variables, changelog: '- a' }))).toEqual([])
    expect(formatSlackMessage({
      variables,
      changelog: '- a',
      template: 'text',
      credit: true,
    })).toHaveLength(1)
  })

  it('When the changelog is of any length, Then it is the same with and without the credit, and Slack accepts it', () => {
    let left = 0
    for (const lines of [
      1,
      20,
      40,
      55,
      60,
      61,
      62,
      63,
      64,
      65,
      66,
      70,
      200,
    ]) {
      const changelog = Array.from({ length: lines }, (_, index) => `### Title ${index}\n\n- a change ${'x'.repeat(150)}`).join('\n\n')
      const blocks = formatSlackMessage({
        variables,
        changelog,
        changelogFormat: 'full',
        credit: true,
      })
      const without = formatSlackMessage({ variables, changelog, changelogFormat: 'full' })

      expect(blocks.slice(0, without.length)).toEqual(without)
      expect(blocks.length).toBeLessThanOrEqual(SLACK_MAX_BLOCKS)
      expect(JSON.stringify(blocks).length).toBeLessThanOrEqual(SLACK_RICH_TEXT_MESSAGE_MAX_LENGTH)
      left += contextsOf(blocks).length
    }
    expect(left).toBeGreaterThan(0)
  })

  it('When the versions already take every block, Then the credit is left out, nothing else', () => {
    // A header, a divider and the buttons around the sections
    const sections: SlackReleaseSection[] = Array.from({ length: SLACK_MAX_BLOCKS - 3 }, (_, index) => ({ title: `v${index}`, changelog: '- a' }))
    const withCredit = formatSlackMessage({ variables, changelog: sections, credit: true })

    expect(withCredit).toHaveLength(SLACK_MAX_BLOCKS)
    expect(withCredit).toEqual(formatSlackMessage({ variables, changelog: sections }))
  })
})

describe('Given a Slack message with a credit', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function post(options: { credit?: boolean, template?: string }) {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    await postReleaseToSlack({
      variables,
      changelog: '- a',
      webhookUrl: 'https://slack.example',
      ...options,
    })

    return JSON.parse(fetchMock.mock.calls[0]![1].body)
  }

  it('Then Slack does not preview its site', async () => {
    expect(await post({ credit: true })).toMatchObject({ unfurl_links: false, unfurl_media: false })
  })

  it.each([
    { credit: false },
    { credit: true, template: 'See https://app.dev' },
  ])('When it has none (%j), Then the previews of its links are left to Slack', async (options) => {
    expect(await post(options)).not.toHaveProperty('unfurl_links')
  })

  it('When it is posted with a token, Then Slack does not preview its site either', async () => {
    await postReleaseToSlack({
      variables,
      changelog: '- a',
      token: 'xoxb',
      channel: 'C1',
      credit: true,
    })

    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: 'C1', unfurl_links: false, unfurl_media: false }))
  })
})

describe('Given the credit of the Teams cards', () => {
  const section: TeamsCardSection = {
    title: 'app 1.1.0',
    message: '',
    version: '1.1.0',
    changelog: '- a change',
    links: [],
    prerelease: false,
  }
  const webhookUrl = 'https://teams.example'

  async function post(cards: { sections: TeamsCardSection[] }[], credit: boolean | typeof APP | { name: string, url: string }) {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 202 }))
    vi.stubGlobal('fetch', fetchMock)
    await postReleaseToTeams({ cards, webhookUrl, credit })
    vi.unstubAllGlobals()

    return fetchMock.mock.calls.map(([, init]) => init.body as string)
  }
  const lastTextOf = (body: string) => JSON.parse(body).attachments[0].content.body.at(-1)

  it('Then only the last card has it, small and as a link', async () => {
    const [first, last] = await post([
      {
        sections: [section],
      },
      {
        sections: [section],
      },
    ], true)

    expect(first).not.toContain('Released with')
    expect(lastTextOf(last!)).toMatchObject({
      type: 'TextBlock',
      text: 'Released with [relizy](https://relizy.dev)',
      size: 'Small',
      isSubtle: true,
    })
  })

  it('Then credits another tool, its markdown escaped, or nobody', async () => {
    expect(lastTextOf((await post([
      {
        sections: [section],
      },
    ], APP))[0]!).text).toBe('Released with [App](https://app.dev)')
    expect(lastTextOf((await post([
      {
        sections: [section],
      },
    ], { name: '[A]_*', url: 'https://a.dev/(x)' }))[0]!).text)
      .toBe('Released with [\\[A\\]\\_\\*](https://a.dev/%28x%29)')
    expect((await post([
      {
        sections: [section],
      },
    ], false))[0]).not.toContain('Released with')
  })

  it('When the changelog is too long, Then it is cut as without the credit', async () => {
    const changelog = `- a change ${'x'.repeat(100)}\n`.repeat(500)
    const [body] = await post([
      {
        sections: [
          { ...section, changelog },
        ],
      },
    ], true)
    const [without] = await post([
      {
        sections: [
          { ...section, changelog },
        ],
      },
    ], false)
    const textsOf = (message: string) => message.split('Released with')[0]!.match(/a change/g)!.length

    expect(Buffer.byteLength(body!)).toBeLessThanOrEqual(TEAMS_MAX_PAYLOAD_BYTES)
    expect(textsOf(body!)).toBe(textsOf(without!))
  })

  it('When only the credit makes the card too big, Then the card is posted without it', async () => {
    const empty = { ...section, changelog: '' }
    const size = Buffer.byteLength((await post([
      {
        sections: [empty],
      },
    ], false))[0]!)
    const full = { ...empty, title: `${empty.title}${'x'.repeat(TEAMS_MAX_PAYLOAD_BYTES - size - 10)}` }
    const [body] = await post([
      {
        sections: [full],
      },
    ], true)

    expect(fitTeamsCard({
      sections: [full],
    }, {}).sections[0]!.title).toBe(full.title)
    expect(body).not.toContain('Released with')
  })
})
