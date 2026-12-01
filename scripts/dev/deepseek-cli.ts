// Week 2 spike: one tool-call round trip against the real DeepSeek API, run by hand.
//   npm run deepseek:cli
//   npm run record:deepseek    # also saves scrubbed SSE fixtures
// Configuration comes from the environment, which the npm scripts fill from .env (see
// .env.example). The key is never written anywhere.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { createDeepSeekProvider } from '../../src/core/llm/deepseek.ts'
import type { ChatMessage, ToolDefinition } from '../../src/core/llm/provider.ts'

const { values } = parseArgs({
  options: { record: { type: 'boolean', default: false }, model: { type: 'string' } }
})
// Empty values in .env count as unset.
const env = (name: string) => process.env[name]?.trim() || undefined
const model = values.model ?? env('DEEPSEEK_MODEL')
const baseUrl = env('DEEPSEEK_BASE_URL')
const apiKey = env('DEEPSEEK_API_KEY')
if (!apiKey) {
  console.error('Set DEEPSEEK_API_KEY in .env (copy .env.example) or the environment first.')
  process.exit(1)
}

const fixtureDirectory = join(import.meta.dirname, '../../test/fixtures/deepseek')
const recordings: Promise<string>[] = []
// Turn 1 calls the tool, turn 2 answers; the replay tests load these names.
const recordedNames = ['recorded-tool-call', 'recorded-answer']

// Removes response identifiers and timestamps; tool call IDs are kept so replays stay linked.
function scrub(sse: string): string {
  return sse
    .replace(/"id":"[^"]*","object"/g, '"id":"<id>","object"')
    .replace(/"created":\d+/g, '"created":0')
    .replace(/"system_fingerprint":"[^"]*"/g, '"system_fingerprint":"<fingerprint>"')
}

const recordingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (!response.body) return response
  const [mine, theirs] = response.body.tee()
  recordings.push(new Response(theirs).text().then(scrub))
  return new Response(mine, response)
}

const provider = createDeepSeekProvider({
  apiKey,
  ...(model ? { model } : {}),
  ...(baseUrl ? { baseUrl } : {}),
  ...(values.record ? { fetch: recordingFetch } : {})
})

const clock: ToolDefinition = {
  name: 'get_current_time',
  description: '返回指定时区的当前时间（ISO 8601）',
  parameters: {
    type: 'object',
    properties: { timezone: { type: 'string', description: 'IANA 时区，如 Asia/Shanghai' } },
    required: ['timezone']
  }
}

function runTool(args: string): string {
  const { timezone } = JSON.parse(args) as { timezone?: string }
  const time = new Date().toLocaleString('sv-SE', { timeZone: timezone ?? 'UTC' })
  return JSON.stringify({ timezone, time })
}

const messages: ChatMessage[] = [
  { role: 'user', content: '现在上海几点？请调用工具查询后用一句话回答。' }
]

for (let turn = 1; turn <= 3; turn += 1) {
  console.log(`\n── 第 ${turn} 轮请求`)
  for await (const event of provider.stream({ messages, tools: [clock] })) {
    if (event.type === 'reasoning') process.stdout.write(`\x1b[2m${event.text}\x1b[0m`)
    if (event.type === 'text') process.stdout.write(event.text)
    if (event.type !== 'done') continue
    console.log(`\n── 结束：${event.finishReason}，用量 ${JSON.stringify(event.usage)}`)
    messages.push(event.message)
    for (const call of event.message.toolCalls ?? []) {
      const result = runTool(call.arguments)
      console.log(`── 工具 ${call.name}(${call.arguments}) → ${result}`)
      messages.push({ role: 'tool', toolCallId: call.id, content: result })
    }
  }
  if (messages.at(-1)?.role !== 'tool') break
}

if (values.record) {
  ;(await Promise.all(recordings)).forEach((sse, index) => {
    const name = recordedNames[index] ?? `recorded-turn-${index + 1}`
    const file = join(fixtureDirectory, `${name}.sse`)
    writeFileSync(file, sse)
    console.log(`已写入 ${file}，提交前请人工检查`)
  })
}
