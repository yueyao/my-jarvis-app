import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http'
import { join } from 'node:path'

// T2 (docs/testing.md): a DeepSeek stand-in on a random loopback port for L3 provider tests.
export type FakeScenario =
  | { kind: 'replay'; fixture: string } // serve a recorded SSE fixture
  | { kind: 'status'; status: number } // fail with an HTTP error status
  | { kind: 'stall'; afterChunks: number; fixture?: string } // then stay silent, for timeouts
  | { kind: 'cut'; afterChunks: number; fixture?: string } // then drop the connection

export interface FakeRequest {
  method: string | undefined
  url: string | undefined
  headers: IncomingHttpHeaders
  body: unknown
}

export interface FakeDeepSeek {
  baseUrl: string
  requests: FakeRequest[]
  close(): Promise<void>
}

const fixtureDirectory = join(import.meta.dirname, '../fixtures/deepseek')

/** Splits a fixture into SSE events, each still ending with its blank line. */
export function readFixtureChunks(name: string): string[] {
  if (!/^[\w-]+$/.test(name)) throw new Error(`Invalid fixture name: ${name}`)
  return readFileSync(join(fixtureDirectory, `${name}.sse`), 'utf8').split(/(?<=\n\n)/)
}

function writeChunk(response: ServerResponse, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    response.write(chunk, (error) => (error ? reject(error) : resolve()))
  })
}

async function respond(scenario: FakeScenario, response: ServerResponse) {
  if (scenario.kind === 'status') {
    response.writeHead(scenario.status, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: { message: 'synthetic failure', type: 'synthetic' } }))
    return
  }
  const fixture = scenario.kind === 'replay' ? scenario.fixture : (scenario.fixture ?? 'text')
  const chunks = readFixtureChunks(fixture)
  const count = scenario.kind === 'replay' ? chunks.length : scenario.afterChunks
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  // Flush each event separately so the client sees them arrive one by one.
  for (const chunk of chunks.slice(0, count)) await writeChunk(response, chunk)
  if (scenario.kind === 'replay') response.end()
  if (scenario.kind === 'cut') response.socket?.destroy()
}

export async function startFakeDeepSeek(scenario: FakeScenario): Promise<FakeDeepSeek> {
  const requests: FakeRequest[] = []
  const server = createServer((request, response) => {
    const parts: Buffer[] = []
    request.on('data', (part: Buffer) => parts.push(part))
    request.on('end', () => {
      const text = Buffer.concat(parts).toString('utf8')
      const { method, url, headers } = request
      requests.push({ method, url, headers, body: text ? JSON.parse(text) : undefined })
      respond(scenario, response).catch(() => response.destroy())
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Fake DeepSeek has no TCP port')
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    async close() {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    }
  }
}
