import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createWorkspaceFixture } from '../../../test/support/workspace-fixture.ts'
import { listFiles } from '../tools/list-files.ts'
import { publishDraft, deliveryFiles } from './writer.ts'

const draft = {
  report: '# 决议\n完成 [notes.md:L2]',
  actions: [{ task: '验证 "导入",\n再确认 [notes.md:L3]', owner: 'Mira', due: '2026-12-01' }]
}

function setup(t: TestContext) {
  const fixture = createWorkspaceFixture('01-orchard-weekly')
  t.after(() => fixture.remove())
  const root = fixture.path
  const task = randomUUID()
  const parent = join(root, 'Jarvis-Output')
  return { root, task, parent, dir: join(parent, task) }
}

test('publishes two files together and never feeds the output back into retrieval', (t) => {
  const { root, task, dir, parent } = setup(t)
  publishDraft(root, task, draft)
  assert.deepEqual(readdirSync(parent), [task])
  assert.deepEqual(readdirSync(dir).sort(), ['报告.md', '行动清单.csv'])
  assert.equal(readFileSync(join(dir, '报告.md'), 'utf8'), draft.report)
  assert.equal(
    readFileSync(join(dir, '行动清单.csv'), 'utf8'),
    '\uFEFF行动项,负责人,截止日期\r\n"验证 ""导入"",\n再确认 [notes.md:L3]","Mira","2026-12-01"\r\n'
  )
  assert.deepEqual(
    listFiles(root, { limit: 500 }).files.map((file) => file.path),
    ['notes.md']
  )
  assert.deepEqual(listFiles(root, { directory: 'Jarvis-Output/' + task, limit: 500 }).files, [])
})

test('serializes empty and optional fields and treats formula-like cells as text', (t) => {
  const { root, task, dir } = setup(t)
  publishDraft(root, task, {
    report: '报告',
    actions: [{ task: '=1+1', owner: ' +2', due: '@date' }, { task: '-check' }]
  })
  assert.equal(
    readFileSync(join(dir, '行动清单.csv'), 'utf8'),
    '\uFEFF行动项,负责人,截止日期\r\n"\'=1+1","\' +2","\'@date"\r\n"\'-check","",""\r\n'
  )
  const empty = randomUUID()
  publishDraft(root, empty, { report: '空', actions: [] })
  assert.equal(
    readFileSync(join(root, 'Jarvis-Output', empty, '行动清单.csv'), 'utf8'),
    '\uFEFF行动项,负责人,截止日期\r\n'
  )
})

test('cleans staging after a second file error or a failed rename without touching siblings', (t) => {
  const { root, task, parent } = setup(t)
  mkdirSync(parent)
  writeFileSync(join(parent, 'other'), 'keep')
  let calls = 0
  assert.throws(
    () =>
      publishDraft(root, task, draft, {
        ...deliveryFiles,
        write(path, text) {
          if (++calls === 2) throw new Error('full')
          deliveryFiles.write(path, text)
        }
      }),
    /full/
  )
  assert.equal(calls, 2)
  assert.deepEqual(readdirSync(parent), ['other'])
  assert.throws(
    () =>
      publishDraft(root, task, draft, {
        ...deliveryFiles,
        rename(path) {
          assert.equal(readdirSync(path).length, 2)
          throw new Error('rename failed')
        }
      }),
    /rename failed/
  )
  assert.deepEqual(readdirSync(parent), ['other'])
})

test('validates an unpublished parent, task ID, symlinks and a replaced workspace root', (t) => {
  const { root, task, parent, dir } = setup(t)
  const other = setup(t)
  for (const id of ['../outside', other.root, '', 'a/b'])
    assert.throws(() => publishDraft(root, id, draft))
  assert.deepEqual(readdirSync(root), ['notes.md'])
  symlinkSync(other.root, parent)
  assert.throws(() => publishDraft(root, task, draft))
  assert.deepEqual(readdirSync(other.root), ['notes.md'])
  renameSync(parent, join(root, 'link'))
  mkdirSync(parent)
  symlinkSync(other.root, dir)
  assert.throws(() => publishDraft(root, task, draft))
  renameSync(root, root + '-moved')
  symlinkSync(other.root, root)
  assert.throws(() => publishDraft(root, task, draft))
  assert.deepEqual(readdirSync(other.root), ['notes.md'])
})

test('recovers a complete prior publication and refuses to overwrite a partial or changed one', (t) => {
  const { root, task, dir } = setup(t)
  publishDraft(root, task, draft)
  const report = join(dir, '报告.md')
  const inode = statSync(report).ino
  publishDraft(root, task, draft)
  assert.equal(statSync(report).ino, inode)
  writeFileSync(report, 'user changes')
  assert.throws(() => publishDraft(root, task, draft))
  assert.equal(readFileSync(report, 'utf8'), 'user changes')
  renameSync(report, join(root, 'old.md'))
  assert.throws(() => publishDraft(root, task, draft))
  symlinkSync(join(root, 'old.md'), report)
  assert.throws(() => publishDraft(root, task, draft))
})

test('refuses a non-directory or an in-workspace link instead of redirecting a delivery', (t) => {
  const { root, task, parent } = setup(t)
  writeFileSync(parent, 'original')
  assert.throws(() => publishDraft(root, task, draft), /Invalid output directory/)
  assert.equal(readFileSync(parent, 'utf8'), 'original')
  renameSync(parent, join(root, 'original'))
  const other = join(root, 'elsewhere')
  mkdirSync(other)
  symlinkSync(other, parent)
  assert.throws(() => publishDraft(root, task, draft), /Invalid output directory/)
  assert.deepEqual(readdirSync(other), [])
})
