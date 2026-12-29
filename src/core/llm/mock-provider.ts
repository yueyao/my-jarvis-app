import { ProviderError } from './provider.ts'
import type { ChatRequest, FinishReason, Provider, StreamEvent, ToolCall } from './provider.ts'

// T3 (docs/testing.md): scripted model responses for runtime tests. Never calls the
// network and never depends on wall-clock time except where a test asks for it.

export type MockStep =
  | { kind: 'tool_call'; name: string; args: unknown; callId?: string; reasoning?: string }
  | { kind: 'text'; text: string; chunks?: number }
  | { kind: 'error'; code: 'unauthorized' | 'rate_limited' | 'network' | 'timeout' }
  | { kind: 'hang' }
  | { kind: 'cut'; afterChunks: number }

export interface MockScript {
  steps: MockStep[]
  /** `repeat-last` replays the final step forever, which drives loop-guard tests. */
  onExhausted?: 'fail' | 'repeat-last'
}

export interface MockProvider extends Provider {
  /** Every request the runtime sent, in order. Assert on this for context and budgets. */
  readonly requests: ChatRequest[]
}

interface MockResponse {
  text: string
  toolCalls: ToolCall[]
  finishReason: FinishReason
}

// Call ids are numbered per provider so a snapshot never depends on test order.
function buildResponse(step: MockStep, nextCallId: () => string): MockResponse {
  if (step.kind === 'tool_call') {
    const id = step.callId ?? nextCallId()
    return {
      text: '',
      toolCalls: [{ id, name: step.name, arguments: JSON.stringify(step.args) }],
      finishReason: 'tool_calls'
    }
  }
  if (step.kind === 'text') {
    return { text: step.text, toolCalls: [], finishReason: 'stop' }
  }
  return { text: '', toolCalls: [], finishReason: 'other' }
}

function splitText(text: string, chunks: number | undefined): string[] {
  const count = Math.max(1, chunks ?? 1)
  if (count === 1) return [text]
  const size = Math.ceil(text.length / count)
  const parts: string[] = []
  for (let index = 0; index < text.length; index += size) {
    parts.push(text.slice(index, index + size))
  }
  return parts
}

async function* emit(
  step: MockStep,
  response: MockResponse,
  signal: AbortSignal | undefined
): AsyncGenerator<StreamEvent, void, undefined> {
  if (step.kind === 'error') throw new ProviderError(step.code)
  if (step.kind === 'hang') {
    await new Promise<void>((_, reject) => {
      const onAbort = () => reject(new ProviderError('cancelled'))
      signal?.addEventListener('abort', onAbort, { once: true })
    })
    return
  }

  const parts = splitText(response.text, step.kind === 'text' ? step.chunks : undefined)
  const cutAt = step.kind === 'cut' ? step.afterChunks : parts.length
  for (const [index, part] of parts.entries()) {
    if (index >= cutAt) throw new ProviderError('network')
    yield { type: 'text', text: part }
  }

  yield {
    type: 'done',
    finishReason: response.finishReason,
    message: {
      role: 'assistant',
      content: response.text,
      ...(step.kind === 'tool_call' && step.reasoning ? { reasoning: step.reasoning } : {}),
      ...(response.toolCalls.length > 0 ? { toolCalls: response.toolCalls } : {})
    }
  }
}

/**
 * Builds a Provider that walks a fixed script. Each `stream` call consumes the next
 * step; when the script runs out it either fails the run or repeats the last step.
 */
export function createMockProvider(script: MockScript): MockProvider {
  const steps = [...script.steps]
  const requests: ChatRequest[] = []
  let cursor = 0
  let callIds = 0
  const nextCallId = () => {
    callIds += 1
    return `call_${callIds}`
  }

  function takeStep(): MockStep {
    const step = steps[cursor]
    if (step) {
      cursor += 1
      return step
    }
    if (script.onExhausted === 'repeat-last' && steps.length > 0) {
      const last = steps[steps.length - 1]
      if (last) return last
    }
    throw new ProviderError('bad_response')
  }

  return {
    name: 'mock',
    requests,
    // Like the DeepSeek provider, failures surface while iterating, never from the call.
    async *stream(request: ChatRequest): AsyncGenerator<StreamEvent, void, undefined> {
      requests.push(request)
      const step = takeStep()
      yield* emit(step, buildResponse(step, nextCallId), request.signal)
    }
  }
}
