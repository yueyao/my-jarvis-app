import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import test from 'node:test'
import { isLoopback, takeViolations } from './network-guard.ts'

async function startLocalServer() {
  const server = http.createServer((_request, response) => response.end('ok'))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { server, origin: `http://127.0.0.1:${address.port}` }
}

async function requestError(request: http.ClientRequest): Promise<Error> {
  const [error] = (await once(request, 'error')) as [Error]
  return error
}

test('is preloaded by the test runner', () => {
  assert.ok(process.execArgv.some((argument) => argument.endsWith('/network-guard.ts')))
})

test('treats only loopback hosts as local', () => {
  for (const host of ['localhost', '127.0.0.1', '127.8.9.10', '::1', '[::1]', '::ffff:127.0.0.1']) {
    assert.equal(isLoopback(host), true, host)
  }
  for (const host of ['example.com', '10.0.0.1', '192.0.2.1', '::2', '127.example.com']) {
    assert.equal(isLoopback(host), false, host)
  }
})

test('rejects fetch to external hosts', async () => {
  await assert.rejects(fetch('https://example.com/a'), /blocked in tests: example\.com$/)
  await assert.rejects(fetch(new URL('http://192.0.2.1:8080/')), /192\.0\.2\.1:8080/)
  assert.deepEqual(takeViolations(), ['example.com', '192.0.2.1:8080'])
})

test('fails http, https and raw sockets to external hosts', async () => {
  const errors = await Promise.all([
    requestError(http.get('http://example.com/')),
    requestError(https.get('https://api.deepseek.com/')),
    once(net.connect(443, '192.0.2.1'), 'error').then(([error]) => error as Error)
  ])
  for (const error of errors) assert.match(error.message, /Network access blocked in tests/)
  assert.deepEqual(takeViolations(), ['example.com', 'api.deepseek.com', '192.0.2.1'])
})

test('allows requests to a local server', async (t) => {
  const { server, origin } = await startLocalServer()
  t.after(() => server.close())

  assert.equal(await (await fetch(origin)).text(), 'ok')
  const [response] = (await once(http.get(origin), 'response')) as [http.IncomingMessage]
  assert.equal(response.statusCode, 200)
  response.resume()
  assert.deepEqual(takeViolations(), [])
})
