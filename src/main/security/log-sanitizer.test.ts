import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logAgentHostCrash, logAgentHostUnavailable, logStartupError } from './log-sanitizer.ts'

test('startup diagnostics emit only known codes and never error text or IPC payloads', (context) => {
  const log = context.mock.method(console, 'error', () => {})
  logStartupError(Object.assign(new Error('synthetic private document'), { code: 'SQLITE_BUSY' }))
  logStartupError(Object.assign(new Error('synthetic private document'), { code: 'synthetic key' }))
  logStartupError({ payload: 'synthetic request' })
  assert.deepEqual(
    log.mock.calls.map((call) => call.arguments),
    [
      ['startup_failed', 'SQLITE_BUSY'],
      ['startup_failed', 'UNKNOWN'],
      ['startup_failed', 'UNKNOWN']
    ]
  )
})

test('Agent host diagnostics carry only an integer exit code', (context) => {
  const log = context.mock.method(console, 'error', () => {})
  logAgentHostCrash(137)
  logAgentHostCrash(Number.NaN)
  logAgentHostUnavailable()
  assert.deepEqual(
    log.mock.calls.map((call) => call.arguments),
    [['agent_host_crashed', 137], ['agent_host_crashed', 'UNKNOWN'], ['agent_host_unavailable']]
  )
})
