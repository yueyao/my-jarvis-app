import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createToolRegistry } from './registry.ts'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'

function registryFor(path: string, onDraft: (draft: ArtifactDraft) => void = () => undefined) {
  return createToolRegistry({ workspace: path, captureDraft: onDraft })
}

test('list_files finds Markdown, text and PDF files but skips other extensions', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const result = registry.execute('list_files', {})
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.result, {
    files: [{ path: 'notes.md', kind: 'text' }],
    truncated: false
  })
})

test('search_docs returns matching path, line number and text for Markdown', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const result = registry.execute('search_docs', { query: 'duplicate filenames' })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const output = result.result as {
    matches: { path: string; line: number; text: string }[]
    truncated: boolean
  }
  assert.deepEqual(output.matches, [
    {
      path: 'notes.md',
      line: 3,
      text: 'Mira will test duplicate filenames by 2026-12-01.'
    }
  ])
  assert.equal(output.truncated, false)
})

test('search_docs citations match the exact bytes in the fixture', (context) => {
  const fixture = createWorkspaceFixture('02-beacon-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)
  const result = registry.execute('search_docs', { query: 'battery draw' })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const [match] = (result.result as { matches: { path: string; line: number; text: string }[] })
    .matches
  assert.ok(match)
  const lines = readFileSync(join(fixture.path, match.path), 'utf8').split(/\r?\n/)
  assert.equal(lines[match.line - 1], match.text)
})

test('read_chunk returns the requested inclusive line range with a valid citation', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const result = registry.execute('read_chunk', { path: 'notes.md', start: 2, end: 3 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.result, {
    supported: true,
    path: 'notes.md',
    start: 2,
    end: 3,
    text: [
      'Offline import processed all 48 sample records.',
      'Mira will test duplicate filenames by 2026-12-01.'
    ].join('\n'),
    truncated: false
  })
})

test('read_chunk clamps to the maximum line window and reports truncation', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  // The fixture ends with a newline, so split() yields a trailing empty fifth line
  // and a request past line 5 is clipped there.
  const result = registry.execute('read_chunk', { path: 'notes.md', start: 1, end: 10_000 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const output = result.result as { end: number; truncated: boolean }
  assert.equal(output.end, 5)
  assert.equal(output.truncated, true)
})

test('PDFs return a structured unsupported result instead of failing', (context) => {
  const fixture = createWorkspaceFixture('08-fen-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const search = registry.execute('search_docs', { query: 'fen' })
  assert.equal(search.ok, true)
  if (search.ok) {
    const output = search.result as { unsupported: { path: string; reason: string }[] }
    assert.equal(output.unsupported.length, 1)
    assert.match(output.unsupported[0]?.reason ?? '', /week 5/)
  }

  const read = registry.execute('read_chunk', { path: 'brief.pdf', start: 1, end: 2 })
  assert.equal(read.ok, true)
  if (read.ok) {
    assert.deepEqual(read.result, {
      supported: false,
      path: 'brief.pdf',
      reason: 'PDF reading is planned for week 5'
    })
  }
})

test('tools reject malformed input and paths outside the workspace', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const invalid = registry.execute('read_chunk', { path: 'notes.md', start: 0, end: 1 })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.ok ? '' : invalid.code, 'invalid_argument')
  assert.match(invalid.ok ? '' : invalid.message, /Too small/)
  const escape = registry.execute('read_chunk', { path: '../notes.md', start: 1, end: 1 })
  assert.equal(escape.ok, false)
  assert.equal(registry.execute('missing_tool', {}).ok, false)
})

test('propose_draft captures the draft and writes nothing to disk', (context) => {
  const fixture = createWorkspaceFixture('16-empty-workspace')
  context.after(() => fixture.remove())
  let captured: ArtifactDraft | null = null
  const registry = registryFor(fixture.path, (draft) => {
    captured = draft
  })

  const result = registry.execute('propose_draft', {
    report: '# Summary\nEverything is on track.',
    actions: [{ task: 'Confirm the export', owner: 'Mira', due: '2026-12-01' }]
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.deepEqual(result.result, {
      accepted: true,
      reportCharacters: 33,
      actionCount: 1
    })
  }
  assert.deepEqual(captured, {
    report: '# Summary\nEverything is on track.',
    actions: [{ task: 'Confirm the export', owner: 'Mira', due: '2026-12-01' }]
  })
  assert.deepEqual(registry.execute('list_files', {}), {
    ok: true,
    result: { files: [{ path: 'empty.txt', kind: 'text' }], truncated: false }
  })
})

test('filesystem failures never expose absolute paths to events or the model', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)

  const missing = registry.execute('read_chunk', { path: 'missing.md', start: 1, end: 1 })
  assert.deepEqual(missing, {
    ok: false,
    code: 'invalid_argument',
    message: 'The file or directory does not exist in the workspace'
  })
  const missingDirectory = registry.execute('list_files', { directory: 'nowhere' })
  assert.equal(missingDirectory.ok, false)
  for (const result of [missing, missingDirectory]) {
    assert.ok(!JSON.stringify(result).includes(fixture.path), 'tool output leaked a local path')
  }
})

test('read_chunk rejects reversed ranges and reports clipping at end of file', (context) => {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  context.after(() => fixture.remove())
  const registry = registryFor(fixture.path)
  const reversed = registry.execute('read_chunk', { path: 'notes.md', start: 3, end: 1 })
  assert.equal(reversed.ok, false)
  const clipped = registry.execute('read_chunk', { path: 'notes.md', start: 4, end: 8 })
  assert.equal(clipped.ok, true)
  if (clipped.ok) assert.equal((clipped.result as { truncated: boolean }).truncated, true)
})
