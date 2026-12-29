import assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexTerms, matchExpression } from './tokenizer.ts'

test('normalizes mixed Chinese and Latin text, indexing both single characters and pairs', () => {
  const tokens = indexTerms('进展Ａb, AB 😀𠮷野').split(' ')
  assert.deepEqual(
    tokens.sort(),
    ['进', '展', '进展', '展a', 'a', 'b', 'ab', '𠮷', '野', '𠮷野'].sort()
  )
})

test('derives only literal FTS terms from a query, including single-character keywords', () => {
  assert.equal(matchExpression('项目完工 A'), '"项目" AND "目完" AND "完工" AND "a"')
  assert.equal(matchExpression('A" OR *'), '"a" AND "or"')
  assert.equal(matchExpression('...'), '')
})
