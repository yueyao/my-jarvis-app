import type { ArtifactDraft } from '../../shared/agent-events.ts'
import type { ChatMessage, Provider, ToolCall, ToolDefinition } from '../llm/provider.ts'
import { ProviderError } from '../llm/provider.ts'

export interface RuntimeLimits {
  /** Model turns before the run stops with the `max_steps` guard. */
  maxSteps: number
  /** Longest a single tool call may take before the run stops with `step_timeout`. */
  stepTimeoutMs: number
  /** Sum of prompt and completion tokens across all model turns. */
  tokenBudget: number
  /** Tokens charged per step when the provider reports no usage (the mock does not). */
  estimatedTokensPerStep: number
}

export const defaultLimits: RuntimeLimits = {
  maxSteps: 12,
  stepTimeoutMs: 30_000,
  tokenBudget: 60_000,
  estimatedTokensPerStep: 1_500
}

export type RunKind =
  | { kind: 'draft'; draft: ArtifactDraft }
  | { kind: 'failed'; code: string; detail: string }
  | { kind: 'cancelled' }

export type ToolExecution =
  { ok: true; result: unknown } | { ok: false; code: string; message: string }

export interface RunOptions {
  provider: Provider
  systemPrompt: string
  userMessage: string
  tools: ToolDefinition[]
  executeTool(name: string, input: unknown): ToolExecution | Promise<ToolExecution>
  /**
   * Returns the draft captured by the propose_draft tool during this run, or null.
   * The tool registry owns the capture; the loop only asks whether one exists.
   */
  currentDraft(): ArtifactDraft | null
  onText?(step: number, text: string): void
  onStepStart?(step: number): void
  onToolCall?(step: number, call: ToolCall, input: unknown): void
  onToolResult?(step: number, call: ToolCall, result: ToolExecution): void
  signal?: AbortSignal
  limits?: Partial<RuntimeLimits>
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

/**
 * Runs one tool call with a hard deadline. A tool that never settles still yields a
 * `step_timeout` result, so a hung tool cannot stall the loop forever.
 */
async function executeWithTimeout(
  executeTool: RunOptions['executeTool'],
  name: string,
  input: unknown,
  timeoutMs: number
): Promise<ToolExecution> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<ToolExecution>((resolve) => {
    timer = setTimeout(
      () => resolve({ ok: false, code: 'step_timeout', message: 'Tool call timed out' }),
      timeoutMs
    )
  })
  try {
    return await Promise.race([Promise.resolve().then(() => executeTool(name, input)), deadline])
  } finally {
    clearTimeout(timer)
  }
}

async function runTurn(options: RunOptions, messages: ChatMessage[], step: number) {
  let text = ''
  let toolCalls: ToolCall[] = []
  let tokensUsed = 0
  for await (const event of options.provider.stream({
    messages,
    tools: options.tools,
    ...(options.signal ? { signal: options.signal } : {})
  })) {
    if (event.type !== 'done') continue
    text = event.message.content
    toolCalls = event.message.toolCalls ?? []
    if (event.usage) tokensUsed = event.usage.promptTokens + event.usage.completionTokens
  }
  if (text) options.onText?.(step, text)
  return { text, toolCalls, tokensUsed }
}

/** Feeds tool outcomes back to the model; only timeouts and cancellation end the run. */
async function settleToolCalls(
  options: RunOptions,
  messages: ChatMessage[],
  toolCalls: ToolCall[],
  step: number,
  limits: RuntimeLimits
): Promise<RunKind | null> {
  for (const call of toolCalls) {
    if (options.signal?.aborted) return { kind: 'cancelled' }
    const input = parseArguments(call.arguments)
    options.onToolCall?.(step, call, input)
    const result = await executeWithTimeout(
      (name, value) => options.executeTool(name, value),
      call.name,
      input,
      limits.stepTimeoutMs
    )
    options.onToolResult?.(step, call, result)
    if (!result.ok && result.code === 'step_timeout') return failed(result.code, result.message)
    const observation = result.ok ? result.result : { error: result.code, message: result.message }
    messages.push({ role: 'tool', toolCallId: call.id, content: JSON.stringify(observation) })
  }
  return null
}

/**
 * The bounded Agent loop: model turn → tool calls → observations → draft.
 * Every way the loop can end is a `RunKind`; provider and tool failures never escape.
 */
export async function runAgent(options: RunOptions): Promise<RunKind> {
  const limits = { ...defaultLimits, ...options.limits }
  const messages: ChatMessage[] = [
    { role: 'system', content: options.systemPrompt },
    { role: 'user', content: options.userMessage }
  ]
  let tokensUsed = 0

  for (let step = 1; step <= limits.maxSteps; step += 1) {
    if (options.signal?.aborted) return { kind: 'cancelled' }
    options.onStepStart?.(step)
    try {
      const turn = await runTurn(options, messages, step)
      tokensUsed += turn.tokensUsed > 0 ? turn.tokensUsed : limits.estimatedTokensPerStep
      pushAssistantMessage(messages, turn)
      const stopped = await settleToolCalls(options, messages, turn.toolCalls, step, limits)
      if (stopped) return stopped
      const draft = options.currentDraft()
      if (draft) return { kind: 'draft', draft }
      if (tokensUsed >= limits.tokenBudget) {
        return failed('token_budget', `Token budget ${limits.tokenBudget} exhausted`)
      }
    } catch (error) {
      return translateError(error)
    }
  }
  return failed('max_steps', `Reached the ${limits.maxSteps}-step limit without a draft`)
}

function pushAssistantMessage(
  messages: ChatMessage[],
  turn: { text: string; toolCalls: ToolCall[] }
): void {
  messages.push({
    role: 'assistant',
    content: turn.text,
    ...(turn.toolCalls.length > 0 ? { toolCalls: turn.toolCalls } : {})
  })
}

// Only model failures are an outcome of the run. Anything else, such as an event that
// could not be written, means the host itself is broken and must not be reported as a
// provider error or followed by more writes.
function translateError(error: unknown): RunKind {
  if (!(error instanceof ProviderError)) {
    throw error instanceof Error ? error : new Error('Agent run failed', { cause: error })
  }
  return error.code === 'cancelled' ? { kind: 'cancelled' } : failed('provider_error', error.code)
}

function failed(code: string, detail: string): RunKind {
  return { kind: 'failed', code, detail }
}
