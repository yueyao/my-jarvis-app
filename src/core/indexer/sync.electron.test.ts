import assert from 'node:assert/strict'
import {
  copyFileSync,
  readFileSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'
import { openDatabase } from '../storage/db.ts'
import { createIndexRepository } from '../storage/index-repo.ts'
import { createWorkspaceRepository } from '../storage/workspace-repo.ts'
import { syncWorkspace } from './sync.ts'

function setup(t: TestContext, id = '01-orchard-weekly') {
  const fixture = createWorkspaceFixture(id)
  t.after(() => fixture.remove())
  const db = openDatabase(':memory:')
  t.after(() => db.close())
  const ws = createWorkspaceRepository(db).save(fixture.path)
  const index = createIndexRepository(db, ws.id)
  return { index, db, root: ws.path }
}

test('syncs additions, changes with restored mtime and deletions without reindexing untouched bytes', async (t) => {
  const { index, root, db } = setup(t)
  const path = join(root, '进度.TXT')
  writeFileSync(path, '第一行\r\n导入完成 AB\r\n')
  const original = statSync(path)
  assert.equal((await syncWorkspace(index)).updated, 2)
  assert.deepEqual(index.search('入完成 a', 2).matches, [
    { path: '进度.TXT', line: 2, text: '导入完成 AB' }
  ])
  assert.equal(index.search('入', 1).matches.length, 1)
  assert.equal(index.search('AB', 1).matches.length, 1)
  assert.equal(index.search('导完', 1).matches.length, 0)
  assert.equal(index.search('完成" OR *', 1).matches.length, 0)
  assert.equal(index.search('48', 1).matches.length, 1)
  assert.equal(index.search('.', 1).truncated, true)
  assert.equal((await syncWorkspace(index)).updated, 0)
  utimesSync(path, 1, 1)
  assert.equal((await syncWorkspace(index)).updated, 0)
  writeFileSync(path, '第一行\r\n导出完成 AB\r\n')
  utimesSync(path, original.atime, original.mtime)
  assert.equal((await syncWorkspace(index)).updated, 1)
  assert.equal(index.search('导入', 3).matches.length, 0)
  assert.equal(index.search('导出', 3).matches.length, 1)
  assert.equal(index.parts('进度.TXT', 1, 10).length, 3)
  unlinkSync(path)
  assert.equal((await syncWorkspace(index)).removed, 1)
  assert.deepEqual(index.parts('进度.TXT', 1, 10), [])
  assert.equal(index.search('导出', 3).matches.length, 0)
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM passage_search').get(), { n: 5 })
})

test('keeps a changed file atomic and does not expose stale results after a symlink replacement', async (t) => {
  const { index, root, db } = setup(t)
  const path = join(root, 'notes.md')
  const other = createWorkspaceFixture('09-sundial-meeting')
  t.after(() => other.remove())
  await syncWorkspace(index)
  db.exec(
    "CREATE TRIGGER fail_index BEFORE INSERT ON file_index BEGIN SELECT RAISE(ABORT, 'failure'); END"
  )
  writeFileSync(path, 'Replacement')
  await assert.rejects(syncWorkspace(index), /failure/)
  assert.equal(index.search('48', 1).matches.length, 1)
  db.exec('DROP TRIGGER fail_index')
  unlinkSync(path)
  symlinkSync(join(other.path, 'notes.md'), path)
  await syncWorkspace(index)
  assert.deepEqual(index.parts('notes.md', 1, 5), [])
  assert.equal(index.search('approved', 1).matches.length, 0)
  assert.equal(index.search('48', 1).matches.length, 0)
})

test('scopes files, unsupported pages and FTS matches to the authorized workspace', async (t) => {
  const { index, root, db } = setup(t, '08-fen-weekly')
  const scan = createWorkspaceFixture('19-scanned-pdf')
  t.after(() => scan.remove())
  const other = createIndexRepository(db, createWorkspaceRepository(db).save(scan.path).id)
  await syncWorkspace(index)
  await syncWorkspace(other)
  assert.equal(index.search('retry', 2).matches[0]?.line, 2)
  assert.deepEqual(index.search('Fen', 1).unsupported, [])
  assert.deepEqual(other.search('Fen', 1).matches, [])
  assert.equal(other.search('Fen', 1).unsupported[0]?.reason, 'PDF has no text layer')
  assert.equal(index.parts('brief.pdf', 2, 2)[0]?.kind, 'page')
  assert.throws(() => createIndexRepository(db, 'unknown'), /workspace/)
  const saved = readFileSync(join(root, 'brief.pdf'))
  copyFileSync(join(scan.path, 'scan.pdf'), join(root, 'brief.pdf'))
  await syncWorkspace(index)
  assert.equal(index.search('retry', 2).matches.length, 0)
  writeFileSync(join(root, 'brief.pdf'), saved)
  await syncWorkspace(index)
  assert.equal(index.search('retry', 2).matches.length, 1)
  assert.deepEqual(index.search('retry', 2).unsupported, [])
})
