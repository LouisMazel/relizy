import type { ResolvedRelizyConfig } from '../../config'
import type { AIUsage } from '../../progress'
import type { AIGenerateRequest, AIGenerateResult, AIProvider } from '../provider'
import { spawnSync } from 'node:child_process'
import { logger } from '@maz-ui/node'
import { wrapChangelogPrompt } from '../prompts'

function toTokenCount(value: unknown): number {
  return typeof value === 'number'
    ? value
    : 0
}

/**
 * The tokens of the `result` event (the cached prompt tokens are input tokens
 * too) and the cost estimated by the CLI
 */
function getUsage(result: { events?: { type: string }[], costUsd?: number }): AIUsage {
  const usage = (result.events?.find(event => event.type === 'result') as { usage?: Record<string, unknown> } | undefined)?.usage

  return {
    ...(usage && {
      inputTokens: toTokenCount(usage.input_tokens) + toTokenCount(usage.cache_creation_input_tokens) + toTokenCount(usage.cache_read_input_tokens),
      outputTokens: toTokenCount(usage.output_tokens),
    }),
    ...(result.costUsd !== undefined && { costUsd: result.costUsd }),
  }
}

function claudeBinaryAvailable(): boolean {
  try {
    const result = spawnSync('claude', ['--version'], { stdio: 'ignore' })
    return result.status === 0
  }
  catch {
    return false
  }
}

function resolveAuth(config: ResolvedRelizyConfig) {
  const providerOpts = config.ai?.providers?.['claude-code']
  const tokenOpts = config.tokens?.ai?.['claude-code']

  return {
    apiKey: providerOpts?.apiKey ?? tokenOpts?.apiKey,
    oauthToken: providerOpts?.oauthToken ?? tokenOpts?.oauthToken,
  }
}

export const claudeCodeProvider: AIProvider = {
  name: 'claude-code',

  // The prompt is an argument of the CLI: 128 KiB at most on Linux, what is around the changelog included
  maxPromptSize: 120_000,

  async safetyCheck(config: ResolvedRelizyConfig): Promise<void> {
    const { apiKey, oauthToken } = resolveAuth(config)

    if (!apiKey && !oauthToken) {
      throw new Error(
        'No authentication credential found for claude-code provider. '
        + 'Set one of: ANTHROPIC_API_KEY, RELIZY_ANTHROPIC_API_KEY, '
        + 'CLAUDE_CODE_OAUTH_TOKEN, RELIZY_CLAUDE_CODE_OAUTH_TOKEN, '
        + 'or configure ai.providers[\'claude-code\'].apiKey / oauthToken.',
      )
    }

    try {
      await import('@yoloship/claude-sdk')
    }
    catch {
      throw new Error(
        '@yoloship/claude-sdk is not installed. Install it with: pnpm add -D @yoloship/claude-sdk',
      )
    }

    if (!claudeBinaryAvailable()) {
      throw new Error(
        'The `claude` CLI binary was not found on PATH. '
        + 'Install it with one of:\n'
        + '  • npm install -g @anthropic-ai/claude-code\n'
        + '  • brew install --cask claude-code\n'
        + '  • curl -fsSL https://claude.ai/install.sh | bash',
      )
    }
  },

  async generate(config: ResolvedRelizyConfig, request: AIGenerateRequest): Promise<AIGenerateResult> {
    const { claudeRun } = await import('@yoloship/claude-sdk')
    const auth = resolveAuth(config)
    const model = config.ai?.providers?.['claude-code']?.model

    const hasAuth = !!(auth.apiKey || auth.oauthToken)
    const result = await claudeRun(
      {
        systemPrompt: request.systemPrompt,
        prompt: wrapChangelogPrompt(request.prompt, request.context, request.changes),
        maxTurns: 1,
        effort: 'low',
        disableSlashCommands: true,
        noSessionPersistence: true,
        allowedTools: [],
        // The prompt holds text of contributors: no tool at all
        tools: [],
        settingSources: ['project'],
        ...(model && { model }),
      },
      hasAuth ? auth : undefined,
    )

    logger.verbose('Claude SDK events:', result.events?.map(e => e.type).join(', '))

    return {
      text: (result.output ?? '').trim(),
      usage: getUsage(result),
    }
  },
}
