import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GITLAB_JOB_TOKEN_MR_COMMENT_WARNING } from '../gitlab-auth'
import { detectRunPullRequest, getEnvForgeToken, upsertPullRequestComment } from '../pull-request-comments'

const MARKER = '<!-- my-bot -->'
const BODY = `${MARKER}\nReport`

type Answer = [status: number, body: unknown, headers?: Record<string, string>]

/** A fetch answering in order, recording the method and URL of each call */
function forge(...answers: Answer[]) {
  const calls: string[] = []
  const fetch = vi.fn<typeof globalThis.fetch>((url, init) => {
    calls.push(`${init?.method} ${url}`)
    const [status, body, headers] = answers.shift() ?? [500, 'unexpected call']
    const text = typeof body === 'string'
      ? body
      : JSON.stringify(body)
    return Promise.resolve(new Response(status === 204
      ? null
      : text, { status, headers }))
  })
  return { fetch, calls }
}

const github = {
  provider: 'github' as const,
  repo: 'acme/app',
  token: 'ghp_x',
  number: 42,
  marker: MARKER,
  body: BODY,
}
const gitlab = {
  provider: 'gitlab' as const,
  repo: 'group/app',
  domain: 'gitlab.acme.com',
  token: 'glpat-x',
  number: 7,
  marker: MARKER,
  body: BODY,
}
const GITHUB_COMMENTS = 'https://api.github.com/repos/acme/app/issues/42/comments'
const GITLAB_NOTES = 'https://gitlab.acme.com/api/v4/projects/group%2Fapp/merge_requests/7/notes'

describe('Given upsertPullRequestComment', () => {
  afterEach(() => vi.unstubAllEnvs())

  describe('When no comment holds the marker', () => {
    it('Then creates the comment and gives its URL', async () => {
      const { fetch, calls } = forge(
        [
          200,
          [
            { id: 1, body: 'LGTM' },
          ],
        ],
        [
          201,
          { id: 2, html_url: 'https://github.com/acme/app/pull/42#issuecomment-2' },
        ],
      )

      expect(await upsertPullRequestComment({ ...github, fetch })).toEqual({ action: 'created', url: 'https://github.com/acme/app/pull/42#issuecomment-2' })
      expect(calls).toEqual([`GET ${GITHUB_COMMENTS}?per_page=100`, `POST ${GITHUB_COMMENTS}`])
      expect(fetch.mock.calls[1]![1]).toMatchObject({
        body: JSON.stringify({ body: BODY }),
        headers: { 'Authorization': 'Bearer ghp_x', 'Content-Type': 'application/json' },
      })
    })

    it('Then with onlyIfExists, writes nothing', async () => {
      const { fetch, calls } = forge([200, []])

      expect(await upsertPullRequestComment({ ...github, onlyIfExists: true, fetch })).toEqual({ action: 'skipped', reason: 'No comment holds the marker' })
      expect(calls).toHaveLength(1)
    })
  })

  describe('When a comment holds the marker', () => {
    it('Then updates it in place, with onlyIfExists too', async () => {
      const { fetch, calls } = forge(
        [
          200,
          [
            { id: 9, body: `old\n${MARKER}` },
          ],
        ],
        [
          200,
          { id: 9, html_url: 'https://github.com/acme/app/pull/42#issuecomment-9' },
        ],
      )

      expect(await upsertPullRequestComment({ ...github, onlyIfExists: true, fetch })).toEqual({ action: 'updated', url: 'https://github.com/acme/app/pull/42#issuecomment-9' })
      expect(calls[1]).toBe('PATCH https://api.github.com/repos/acme/app/issues/comments/9')
    })

    it('Then finds it on a later page', async () => {
      const next = `${GITHUB_COMMENTS}?per_page=100&page=2`
      const { fetch, calls } = forge(
        [
          200,
          [
            { id: 1, body: 'LGTM' },
          ],
          { link: `<${next}>; rel="next", <${next}>; rel="last"` },
        ],
        [
          200,
          [
            { id: 150, body: MARKER },
          ],
        ],
        [
          200,
          { id: 150 },
        ],
      )

      expect((await upsertPullRequestComment({ ...github, fetch })).action).toBe('updated')
      expect(calls).toEqual([`GET ${GITHUB_COMMENTS}?per_page=100`, `GET ${next}`, 'PATCH https://api.github.com/repos/acme/app/issues/comments/150'])
    })

    it('Then rewrites the first marker found among several, by priority', async () => {
      const { fetch, calls } = forge(
        [
          200,
          [
            { id: 1, body: MARKER },
            { id: 2, body: '<!-- preview -->' },
          ],
        ],
        [
          200,
          { id: 2 },
        ],
      )

      await upsertPullRequestComment({
        ...github,
        marker: ['<!-- preview -->', MARKER],
        fetch,
      })
      expect(calls[1]).toContain('/issues/comments/2')
    })

    it('Then recreate posts a new one and deletes the old one', async () => {
      const { fetch, calls } = forge([
        200,
        [
          { id: 9, body: MARKER },
        ],
      ], [
        201,
        { id: 10 },
      ], [204, null])

      expect((await upsertPullRequestComment({ ...github, mode: 'recreate', fetch })).action).toBe('created')
      expect(calls).toEqual([`GET ${GITHUB_COMMENTS}?per_page=100`, `POST ${GITHUB_COMMENTS}`, 'DELETE https://api.github.com/repos/acme/app/issues/comments/9'])
    })

    it('Then recreate keeps the new one when the old one cannot be deleted, and tells it', async () => {
      const warn = vi.fn()
      const { fetch } = forge([
        200,
        [
          { id: 9, body: MARKER },
        ],
      ], [
        201,
        { id: 10 },
      ], [404, 'Not Found'])

      expect((await upsertPullRequestComment({
        ...github,
        mode: 'recreate',
        fetch,
        logger: { warn },
      })).action).toBe('created')
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('previous comment'))
    })

    it('Then append posts a new one without reading the others', async () => {
      const { fetch, calls } = forge([
        201,
        { id: 10 },
      ])

      expect((await upsertPullRequestComment({ ...github, mode: 'append', fetch })).action).toBe('created')
      expect(calls).toEqual([`POST ${GITHUB_COMMENTS}`])
    })
  })

  describe('When the marker is empty', () => {
    it('Then throws before any call, an empty marker matching every comment', async () => {
      const { fetch } = forge()

      await expect(upsertPullRequestComment({ ...github, marker: '', fetch })).rejects.toThrow('marker')
      await expect(upsertPullRequestComment({
        ...github,
        marker: [MARKER, ''],
        fetch,
      })).rejects.toThrow('marker')
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('When the comments are paginated', () => {
    it('Then never follows a next page on another origin', async () => {
      const { fetch, calls } = forge([
        200,
        [],
        { link: '<https://evil.example/comments?page=2>; rel="next"' },
      ], [
        201,
        { id: 1 },
      ])

      await upsertPullRequestComment({ ...github, fetch })
      expect(calls).toEqual([`GET ${GITHUB_COMMENTS}?per_page=100`, `POST ${GITHUB_COMMENTS}`])
    })
  })

  describe('When the token cannot comment', () => {
    it('Then without token, tells it without calling the forge', async () => {
      const { fetch } = forge()

      expect(await upsertPullRequestComment({ ...github, token: undefined, fetch })).toEqual({
        action: 'skipped',
        reason: expect.stringContaining('GITHUB_TOKEN'),
      })
      expect(fetch).not.toHaveBeenCalled()
    })

    it('Then with the CI_JOB_TOKEN of GitLab, tells it without calling the forge', async () => {
      vi.stubEnv('CI_JOB_TOKEN', 'job')
      const { fetch } = forge()

      expect(await upsertPullRequestComment({ ...gitlab, token: 'job', fetch })).toEqual({ action: 'skipped', reason: GITLAB_JOB_TOKEN_MR_COMMENT_WARNING })
      expect(fetch).not.toHaveBeenCalled()
    })

    it('Then with a read-only token (pull request from a fork), skips without throwing', async () => {
      const { fetch } = forge([200, []], [403, '{"message":"Resource not accessible by integration"}'])

      expect(await upsertPullRequestComment({ ...github, fetch })).toEqual({
        action: 'skipped',
        reason: expect.stringContaining('read-only'),
      })
    })

    it('Then a rate limit (403) still throws', async () => {
      const { fetch } = forge([
        403,
        'API rate limit exceeded',
        { 'x-ratelimit-remaining': '0' },
      ])

      await expect(upsertPullRequestComment({ ...github, fetch })).rejects.toThrow('403')
    })

    it('Then a secondary rate limit (403 with retry-after) still throws', async () => {
      const { fetch } = forge([
        403,
        'You have exceeded a secondary rate limit',
        { 'retry-after': '60' },
      ])

      await expect(upsertPullRequestComment({ ...github, fetch })).rejects.toThrow('403')
    })

    it('Then another error of the forge throws', async () => {
      const { fetch } = forge([500, 'boom'])

      await expect(upsertPullRequestComment({ ...github, fetch })).rejects.toThrow(`[GET] "${GITHUB_COMMENTS}?per_page=100": 500 boom`)
    })
  })

  describe('When the forge is GitLab or GitHub Enterprise', () => {
    it('Then updates the note of a self-hosted GitLab and gives its URL', async () => {
      const { fetch, calls } = forge(
        [
          200,
          [
            { id: 3, body: MARKER },
          ],
          { 'x-next-page': '' },
        ],
        [
          200,
          { id: 3 },
        ],
      )

      expect(await upsertPullRequestComment({ ...gitlab, fetch })).toEqual({ action: 'updated', url: 'https://gitlab.acme.com/group/app/-/merge_requests/7#note_3' })
      expect(calls).toEqual([`GET ${GITLAB_NOTES}?per_page=100`, `PUT ${GITLAB_NOTES}/3`])
      expect(fetch.mock.calls[0]![1]!.headers).toEqual({ 'PRIVATE-TOKEN': 'glpat-x' })
    })

    it('Then follows the x-next-page of GitLab', async () => {
      const { fetch, calls } = forge(
        [
          200,
          [],
          { 'x-next-page': '2' },
        ],
        [
          200,
          [
            { id: 4, body: MARKER },
          ],
        ],
        [
          200,
          { id: 4 },
        ],
      )

      await upsertPullRequestComment({ ...gitlab, fetch })
      expect(calls[1]).toBe(`GET ${GITLAB_NOTES}?per_page=100&page=2`)
    })

    it('Then uses the apiUrl of a GitLab under a path, for the calls and the URL of the note', async () => {
      const { fetch, calls } = forge([
        201,
        { id: 5 },
      ])

      expect(await upsertPullRequestComment({
        ...gitlab,
        apiUrl: 'https://acme.local/gitlab/api/v4/',
        mode: 'append',
        fetch,
      })).toEqual({ action: 'created', url: 'https://acme.local/gitlab/group/app/-/merge_requests/7#note_5' })
      expect(calls).toEqual(['POST https://acme.local/gitlab/api/v4/projects/group%2Fapp/merge_requests/7/notes'])
    })

    it('Then calls the /api/v3 of GitHub Enterprise Server', async () => {
      const { fetch, calls } = forge([
        201,
        { id: 1 },
      ])

      await upsertPullRequestComment({
        ...github,
        domain: 'github.acme.com',
        mode: 'append',
        fetch,
      })
      expect(calls).toEqual(['POST https://github.acme.com/api/v3/repos/acme/app/issues/42/comments'])
    })
  })
})

describe('Given detectRunPullRequest', () => {
  let dir: string | undefined

  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = undefined
    }
  })

  function event(payload: unknown): string {
    dir = mkdtempSync(join(tmpdir(), 'relizy-event-'))
    const path = join(dir, 'event.json')
    writeFileSync(path, JSON.stringify(payload))
    return path
  }

  it('When a GitHub run is for a pull request of the repository, Then reads it from the event', () => {
    const path = event({
      pull_request: {
        number: 42,
        state: 'open',
        html_url: 'https://github.com/acme/app/pull/42',
        base: {
          repo: { full_name: 'acme/app' },
        },
        head: {
          repo: { full_name: 'acme/app' },
        },
      },
    })

    expect(detectRunPullRequest({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: path })).toEqual({
      provider: 'github',
      repo: 'acme/app',
      domain: 'github.com',
      number: 42,
      url: 'https://github.com/acme/app/pull/42',
      apiUrl: 'https://api.github.com',
      fork: false,
      state: 'open',
    })
  })

  it('When the pull request comes from a fork (pull_request_target), Then tells it', () => {
    const path = event({
      pull_request: {
        number: 5,
        base: {
          repo: { full_name: 'acme/app' },
        },
        head: {
          repo: { full_name: 'someone/app' },
        },
      },
    })

    expect(detectRunPullRequest({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request_target', GITHUB_EVENT_PATH: path })).toMatchObject({ number: 5, repo: 'acme/app', fork: true })
  })

  it('When the pull request is merged on GitHub Enterprise, Then tells it with the host', () => {
    const path = event({
      action: 'closed',
      pull_request: { number: 8, state: 'closed', merged: true },
    })

    expect(detectRunPullRequest({
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_PATH: path,
      GITHUB_REPOSITORY: 'acme/app',
      GITHUB_SERVER_URL: 'https://github.acme.com',
    })).toMatchObject({
      domain: 'github.acme.com',
      url: 'https://github.acme.com/acme/app/pull/8',
      state: 'merged',
    })
  })

  it('When the event is unreadable, Then reads the ref of a pull_request run only', () => {
    expect(detectRunPullRequest({
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_REF: 'refs/pull/12/merge',
      GITHUB_REPOSITORY: 'acme/app',
    })).toMatchObject({ number: 12, repo: 'acme/app', apiUrl: 'https://api.github.com' })
    expect(detectRunPullRequest({
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      GITHUB_REF: 'refs/pull/12/merge',
      GITHUB_REPOSITORY: 'acme/app',
    })).toBeUndefined()
  })

  it('When the pull request is closed without merge, or its fork deleted, Then tells it', () => {
    const path = event({
      action: 'closed',
      pull_request: {
        number: 3,
        merged: false,
        base: {
          repo: { full_name: 'acme/app' },
        },
        head: { repo: null },
      },
    })

    expect(detectRunPullRequest({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: path })).toMatchObject({ state: 'closed', fork: true })
  })

  it('When a GitLab pipeline of merge request comes from a fork, Then the merge request lives in the target project', () => {
    expect(detectRunPullRequest({
      GITLAB_CI: 'true',
      CI_MERGE_REQUEST_IID: '7',
      CI_PROJECT_PATH: 'someone/app',
      CI_MERGE_REQUEST_PROJECT_PATH: 'group/app',
      CI_MERGE_REQUEST_PROJECT_URL: 'https://gitlab.acme.com:8443/group/app',
      CI_MERGE_REQUEST_PROJECT_ID: '1',
      CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '2',
      CI_SERVER_URL: 'https://gitlab.acme.com:8443',
      CI_API_V4_URL: 'https://gitlab.acme.com:8443/api/v4',
    })).toEqual({
      provider: 'gitlab',
      repo: 'group/app',
      domain: 'gitlab.acme.com:8443',
      number: 7,
      url: 'https://gitlab.acme.com:8443/group/app/-/merge_requests/7',
      apiUrl: 'https://gitlab.acme.com:8443/api/v4',
      fork: true,
      state: 'open',
    })
  })

  it('When the job is not for a pull request, Then there is none', () => {
    expect(detectRunPullRequest({ GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: 'acme/app' })).toBeUndefined()
    expect(detectRunPullRequest({ GITLAB_CI: 'true', CI_PROJECT_PATH: 'group/app' })).toBeUndefined()
    expect(detectRunPullRequest({})).toBeUndefined()
  })
})

describe('Given getEnvForgeToken', () => {
  it('Then reads the variables of the forge in the order of the CLI', () => {
    expect(getEnvForgeToken('github', { GH_TOKEN: 'gh', GITHUB_TOKEN: 'github' })).toBe('github')
    expect(getEnvForgeToken('github', { GH_TOKEN: 'gh' })).toBe('gh')
    expect(getEnvForgeToken('gitlab', { CI_JOB_TOKEN: 'job', GITLAB_TOKEN: 'glpat' })).toBe('glpat')
    expect(getEnvForgeToken('gitlab', {})).toBeUndefined()
  })
})
