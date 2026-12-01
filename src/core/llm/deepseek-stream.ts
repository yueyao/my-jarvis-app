import { z } from 'zod'
import {
  ProviderError,
  type AssistantMessage,
  type FinishReason,
  type StreamEvent,
  type ToolCall,
  type Usage
} from './provider.ts'

const toolCallDeltaSchema = z.object({
  index: z.number().int().min(0),
  id: z.string().nullish(),
  function: z.object({ name: z.string().nullish(), arguments: z.string().nullish() }).nullish()
})

const deltaSchema = z.object({
  content: z.string().nullish(),
  reasoning_content: z.string().nullish(),
  tool_calls: z.array(toolCallDeltaSchema).nullish()
})

const chunkSchema = z.object({
  choices: z.array(z.object({ delta: deltaSchema.nullish(), finish_reason: z.string().nullish() })),
  usage: z
    .object({
      prompt_tokens: z.number(),
      completion_tokens: z.number(),
      prompt_cache_hit_tokens: z.number().optional()
    })
    .nullish()
})

type Chunk = z.infer<typeof chunkSchema>

const finishReasons: Partial<Record<string, FinishReason>> = {
  stop: 'stop',
  tool_calls: 'tool_calls',
  length: 'length',
  content_filter: 'content_filter'
}

function parseChunk(payload: string): Chunk {
  let json: unknown
  try {
    json = JSON.parse(payload)
  } catch (error) {
    throw new ProviderError('bad_response', { cause: error })
  }
  const parsed = chunkSchema.safeParse(json)
  if (!parsed.success) throw new ProviderError('bad_response', { cause: parsed.error })
  return parsed.data
}

function toFinishReason(reason: string): FinishReason {
  // DeepSeek stops generation with this reason when it runs out of inference capacity.
  if (reason === 'insufficient_system_resource') throw new ProviderError('server_error')
  return finishReasons[reason] ?? 'other'
}

function mergeToolCall(calls: ToolCall[], part: z.infer<typeof toolCallDeltaSchema>) {
  const call = (calls[part.index] ??= { id: '', name: '', arguments: '' })
  if (part.id) call.id = part.id
  call.name += part.function?.name ?? ''
  call.arguments += part.function?.arguments ?? ''
}

function completeToolCalls(calls: ToolCall[]): ToolCall[] {
  // Array.from visits holes too, so a skipped index is caught as a missing call.
  return Array.from(calls, (call: ToolCall | undefined) => {
    if (!call?.id || !call.name) throw new ProviderError('bad_response')
    return call
  })
}

export interface DeepSeekAssembler {
  /** True once `[DONE]` has been seen. */
  readonly complete: boolean
  /** Takes one SSE data payload and returns the events it produces. */
  push(payload: string): StreamEvent[]
}

export function createDeepSeekAssembler(): DeepSeekAssembler {
  let content = ''
  let reasoning = ''
  const calls: ToolCall[] = []
  let finishReason: FinishReason | undefined
  let usage: Usage | undefined
  let complete = false

  function applyDelta(delta: z.infer<typeof deltaSchema>, events: StreamEvent[]) {
    if (delta.reasoning_content) {
      reasoning += delta.reasoning_content
      events.push({ type: 'reasoning', text: delta.reasoning_content })
    }
    if (delta.content) {
      content += delta.content
      events.push({ type: 'text', text: delta.content })
    }
    for (const part of delta.tool_calls ?? []) mergeToolCall(calls, part)
  }

  function finish(): StreamEvent {
    if (!finishReason) throw new ProviderError('bad_response')
    const message: AssistantMessage = { role: 'assistant', content }
    if (reasoning) message.reasoning = reasoning
    const toolCalls = completeToolCalls(calls)
    if (toolCalls.length) message.toolCalls = toolCalls
    return usage
      ? { type: 'done', finishReason, message, usage }
      : { type: 'done', finishReason, message }
  }

  return {
    get complete() {
      return complete
    },
    push(payload) {
      if (complete) throw new ProviderError('bad_response')
      if (payload === '[DONE]') {
        complete = true
        return [finish()]
      }
      const chunk = parseChunk(payload)
      const events: StreamEvent[] = []
      for (const choice of chunk.choices) {
        if (choice.delta) applyDelta(choice.delta, events)
        if (choice.finish_reason) finishReason = toFinishReason(choice.finish_reason)
      }
      if (chunk.usage) {
        const { prompt_tokens, completion_tokens, prompt_cache_hit_tokens = 0 } = chunk.usage
        usage = {
          promptTokens: prompt_tokens,
          completionTokens: completion_tokens,
          cacheHitTokens: prompt_cache_hit_tokens
        }
      }
      return events
    }
  }
}
