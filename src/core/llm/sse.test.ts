import assert from 'node:assert/strict'
import test from 'node:test'
import { createSseDecoder } from './sse.ts'

function decodeAll(pieces: string[]): string[] {
  const decoder = createSseDecoder()
  return pieces.flatMap((piece) => decoder.push(piece))
}

const stream = 'data: {"a":1}\n\n: keep-alive\n\ndata: 第一行\ndata:第二行\n\ndata: [DONE]\n\n'
const expected = ['{"a":1}', '第一行\n第二行', '[DONE]']

test('decodes data payloads and skips comments', () => {
  assert.deepEqual(decodeAll([stream]), expected)
})

test('gives the same payloads for every split into two or three pieces', () => {
  for (let first = 0; first <= stream.length; first += 1) {
    assert.deepEqual(decodeAll([stream.slice(0, first), stream.slice(first)]), expected)
    for (let second = first; second <= stream.length; second += 7) {
      const pieces = [stream.slice(0, first), stream.slice(first, second), stream.slice(second)]
      assert.deepEqual(decodeAll(pieces), expected, `split at ${first}, ${second}`)
    }
  }
})

test('accepts CRLF and lone CR line endings, including CRLF split across pieces', () => {
  assert.deepEqual(decodeAll(['data: a\r\n\r\ndata: b\r\rdata: c\n\n']), ['a', 'b', 'c'])
  assert.deepEqual(decodeAll(['data: a\r', '\n', '\r', '\ndata: b\r\n\r\n']), ['a', 'b'])
})

test('ignores other fields and events without data', () => {
  const pieces = ['event: ping\nid: 7\nretry: 10\n\n', 'data\n\n', 'data: x\nevent: y\n\n']
  assert.deepEqual(decodeAll(pieces), ['', 'x'])
})

test('keeps an unterminated event buffered', () => {
  const decoder = createSseDecoder()
  assert.deepEqual(decoder.push('data: partial\n'), [])
  assert.deepEqual(decoder.push('\n'), ['partial'])
})
