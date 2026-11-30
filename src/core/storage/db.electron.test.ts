import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { migrate, migrations, openDatabase, type Migration } from './db.ts'

const tableNames = (db: Database.Database) =>
  db
    .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map(({ name }) => name)

test('records the schema version and does not rerun applied migrations on reopen', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-migrate-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')

  openDatabase(filename).close()
  const db = openDatabase(filename)
  try {
    assert.equal(db.pragma('user_version', { simple: true }), migrations.length)
    assert.ok(tableNames(db).includes('task_events'))
  } finally {
    db.close()
  }
})

test('applies only pending steps in order', () => {
  const db = new Database(':memory:')
  try {
    const applied: string[] = []
    const first: Migration = (target) => {
      applied.push('first')
      target.exec('CREATE TABLE first_step (id INTEGER)')
    }
    const second: Migration = (target) => {
      applied.push('second')
      target.exec('ALTER TABLE first_step ADD COLUMN label TEXT')
    }
    migrate(db, [first])
    migrate(db, [first, second])
    migrate(db, [first, second])
    assert.deepEqual(applied, ['first', 'second'])
    assert.equal(db.pragma('user_version', { simple: true }), 2)
  } finally {
    db.close()
  }
})

test('rolls back every pending step and the version when a step fails', () => {
  const db = new Database(':memory:')
  try {
    const create: Migration = (target) => target.exec('CREATE TABLE partial_step (id INTEGER)')
    const fail: Migration = () => {
      throw new Error('synthetic migration failure')
    }
    assert.throws(() => migrate(db, [create, fail]), /synthetic migration failure/)
    assert.equal(db.pragma('user_version', { simple: true }), 0)
    assert.deepEqual(tableNames(db), [])
  } finally {
    db.close()
  }
})

test('refuses a database written by a newer schema', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-migrate-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')
  const newer = new Database(filename)
  newer.pragma(`user_version = ${migrations.length + 1}`)
  newer.close()

  assert.throws(() => openDatabase(filename), /Unsupported database schema version/)
  const untouched = new Database(filename)
  try {
    assert.equal(untouched.pragma('user_version', { simple: true }), migrations.length + 1)
    assert.deepEqual(tableNames(untouched), [])
  } finally {
    untouched.close()
  }
})
