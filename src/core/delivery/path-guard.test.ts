import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { canonicalizeWorkspace, resolveWorkspacePath } from './path-guard.ts'

test('resolves existing paths only within the authorized workspace', (context) => {
  const temporary = realpathSync(mkdtempSync(join(tmpdir(), 'jarvis-path-')))
  context.after(() => rmSync(temporary, { recursive: true, force: true }))

  const root = join(temporary, 'workspace')
  const sibling = join(temporary, 'workspace-other')
  mkdirSync(root)
  mkdirSync(sibling)
  const document = join(root, 'notes.md')
  writeFileSync(document, 'Example notes')
  writeFileSync(join(sibling, 'notes.md'), 'Other notes')
  symlinkSync(sibling, join(root, 'outside'))
  symlinkSync(document, join(root, 'inside'))

  assert.equal(canonicalizeWorkspace(root), root)
  assert.throws(() => canonicalizeWorkspace(document))
  assert.equal(resolveWorkspacePath(root, 'notes.md'), document)
  assert.equal(resolveWorkspacePath(root, 'inside'), document)
  assert.throws(() => resolveWorkspacePath(root, document), RangeError)
  assert.throws(() => resolveWorkspacePath(root, '../workspace-other/notes.md'), RangeError)
  assert.throws(() => resolveWorkspacePath(root, 'outside/notes.md'), RangeError)
  assert.throws(() => resolveWorkspacePath(root, 'missing.md'), { code: 'ENOENT' })
  assert.throws(() => resolveWorkspacePath(join(root, 'outside'), 'notes.md'), RangeError)
})
