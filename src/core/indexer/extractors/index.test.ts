import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createWorkspaceFixture } from '../../../../test/support/workspace-fixture.ts'
import { extractDocument } from './index.ts'

test('keeps Markdown line numbers, spaces and trailing blank lines', async () => {
  assert.deepEqual(await extractDocument('text', Buffer.from('第一行\r\n  B\n\n')), {
    kind: 'line',
    parts: ['第一行', '  B', '', '']
  })
})

test('extracts one position per PDF page and preserves multiple sentences on that page', async (t) => {
  const fixture = createWorkspaceFixture('08-fen-weekly')
  t.after(() => fixture.remove())
  const bytes = readFileSync(join(fixture.path, 'brief.pdf'))
  assert.deepEqual(await extractDocument('pdf', bytes), {
    kind: 'page',
    parts: [
      'Fen weekly brief - 2026-11-27',
      'Fen recorded 14 successful syncs. Dara will review retry timing by 2026-12-03.'
    ]
  })
  assert.ok(bytes.length > 0)
})

test('identifies a scan separately from a broken PDF without returning parser errors', async (t) => {
  const fixture = createWorkspaceFixture('19-scanned-pdf')
  t.after(() => fixture.remove())
  assert.deepEqual(await extractDocument('pdf', readFileSync(join(fixture.path, 'scan.pdf'))), {
    reason: 'PDF has no text layer'
  })
  assert.deepEqual(await extractDocument('pdf', Buffer.from('invalid')), {
    reason: 'PDF could not be read'
  })
})
