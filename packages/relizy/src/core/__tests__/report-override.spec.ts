import { getReportOverride } from '../report-override'

describe('Given the report flags of the CLI', () => {
  it('When none is given, Then there is no override: the config decides', () => {
    expect(getReportOverride({})).toBeUndefined()
    expect(getReportOverride({}, { status: undefined })).toBeUndefined()
  })

  it('When --report-status or --no-report-status is given, Then it overrides release.report.status', () => {
    expect(getReportOverride({}, { status: true })).toEqual({
      json: undefined,
      dotenv: undefined,
      markdown: undefined,
      status: true,
    })
    expect(getReportOverride({}, { status: false })).toEqual({
      json: undefined,
      dotenv: undefined,
      markdown: undefined,
      status: false,
    })
  })

  it('When --report-status auto is given, Then it is passed as is', () => {
    expect(getReportOverride({}, { status: 'auto' })).toMatchObject({ status: 'auto' })
  })

  it('When a file flag is empty, as an unset variable of the CI, Then it is no override', () => {
    expect(getReportOverride({ reportJson: '' })).toBeUndefined()
  })

  it('When a file flag is given, Then the status is left to the config', () => {
    expect(getReportOverride({ reportJson: 'relizy.json' })).toEqual({ json: 'relizy.json', dotenv: undefined, markdown: undefined })
  })
})
