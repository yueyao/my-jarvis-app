import type { ProviderErrorCode } from '../../shared/error-codes.ts'
import { createDeepSeekAssembler } from './deepseek-stream.ts'
import {
  ProviderError,
  type ChatMessage,
  type ChatRequest,
  type Provider,
  type StreamEvent,
  type ToolDefinition
} from './provider.ts'
import { createSseDecoder } from './sse.ts'

export const deepSeekDefaults = {
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  idleTimeoutMs: 60_000
} as const

export interface DeepSeekOptions {
  apiKey: string
  baseUrl?: string
  model?: string
  /** Longest silence allowed before the first byte and between chunks. */
  idleTimeoutMs?: number
  /** Replaces global fetch, e.g. to record raw responses. */
  fetch?: typeof fetch
}

interface Config {
  apiKey: string
  baseUrl: string
  model: string
  idleTimeoutMs: number
  fetch: typeof fetch
}

const statusCodes: Partial<Record<number, ProviderErrorCode>> = {
  401: 'unauthorized',
  402: 'insufficient_balance',
  403: 'unauthorized',
  408: 'timeout',
  429: 'rate_limited'
}

export function errorCodeForStatus(status: number): ProviderErrorCode {
  return statusCodes[status] ?? (status >= 500 ? 'server_error' : 'invalid_request')
}

function toWireMessage(message: ChatMessage) {
  switch (message.role) {
    case 'assistant':
      return {
        role: 'assistant',
        content: message.content,
        reasoning_content: message.reasoning,
        tool_calls: message.toolCalls?.map(({ id, name, arguments: args }) => ({
          id,
          type: 'function',
          function: { name, arguments: args }
        }))
      }
    case 'tool':
      return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
    default:
      return { role: message.role, content: message.content }
  }
}

function toWireTool(tool: ToolDefinition) {
  return { type: 'function', function: tool }
}

function requestBody(model: string, request: ChatRequest): string {
  // JSON.stringify drops the undefined fields, such as tools on a plain chat turn.
  return JSON.stringify({
    model,
    messages: request.messages.map(toWireMessage),
    tools: request.tools?.length ? request.tools.map(toWireTool) : undefined,
    stream: true,
    stream_options: { include_usage: true }
  })
}

function startWatchdog(controller: AbortController, idleTimeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(new ProviderError('timeout')), idleTimeoutMs)
  }
  reset()
  return { reset, stop: () => clearTimeout(timer) }
}

async function openStream(config: Config, request: ChatRequest, signal: AbortSignal) {
  const response = await config.fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json',
      accept: 'text/event-stream'
    },
    body: requestBody(config.model, request),
    signal
  })
  if (response.ok && response.body) return response.body
  await response.body?.cancel()
  const code = response.ok ? 'bad_response' : errorCodeForStatus(response.status)
  throw new ProviderError(code, { status: response.status })
}

async function* readEvents(
  body: ReadableStream<Uint8Array>,
  onBytes: () => void
): AsyncGenerator<StreamEvent, void, undefined> {
  const reader = body.getReader()
  const text = new TextDecoder()
  const sse = createSseDecoder()
  const assembler = createDeepSeekAssembler()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    onBytes()
    for (const payload of sse.push(text.decode(value, { stream: true }))) {
      yield* assembler.push(payload)
    }
  }
  // The connection ended cleanly but before [DONE], e.g. behind a proxy that gave up.
  if (!assembler.complete) throw new ProviderError('network')
}

function classify(error: unknown, signal: AbortSignal): ProviderError {
  // Our own aborts carry the reason (timeout or cancelled), whatever fetch threw.
  if (signal.aborted && signal.reason instanceof ProviderError) return signal.reason
  if (error instanceof ProviderError) return error
  return new ProviderError('network', { cause: error })
}

async function* streamChat(
  config: Config,
  request: ChatRequest
): AsyncGenerator<StreamEvent, void, undefined> {
  if (request.signal?.aborted) throw new ProviderError('cancelled')
  const controller = new AbortController()
  const cancel = () => controller.abort(new ProviderError('cancelled'))
  request.signal?.addEventListener('abort', cancel, { once: true })
  const watchdog = startWatchdog(controller, config.idleTimeoutMs)
  try {
    const body = await openStream(config, request, controller.signal)
    yield* readEvents(body, watchdog.reset)
  } catch (error) {
    throw classify(error, controller.signal)
  } finally {
    watchdog.stop()
    request.signal?.removeEventListener('abort', cancel)
    // Releases the connection when the consumer stops iterating early.
    controller.abort()
  }
}

export function createDeepSeekProvider(options: DeepSeekOptions): Provider {
  const config: Config = {
    apiKey: options.apiKey,
    baseUrl: (options.baseUrl ?? deepSeekDefaults.baseUrl).replace(/\/+$/, ''),
    model: options.model ?? deepSeekDefaults.model,
    idleTimeoutMs: options.idleTimeoutMs ?? deepSeekDefaults.idleTimeoutMs,
    fetch: options.fetch ?? ((input, init) => fetch(input, init))
  }
  return { name: 'deepseek', stream: (request) => streamChat(config, request) }
}
