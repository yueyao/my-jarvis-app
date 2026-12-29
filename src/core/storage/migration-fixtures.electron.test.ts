import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { migrate, migrations } from './db.ts'

// T7 (docs/testing.md): every released schema version has a SQL fixture with synthetic rows.
// Each one must match what its migrations create and must upgrade to the latest version intact.
const fixtureDirectory = join(import.meta.dirname, '__fixtures__')
const fixtures = globSync('schema-v*.sql', { cwd: fixtureDirectory })
  .map((file) => ({ file, version: Number(/^schema-v(\d+)\.sql$/.exec(file)?.[1]) }))
  .sort((a, b) => a.version - b.version)

function loadFixture(file: string) {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(readFileSync(join(fixtureDirectory, file), 'utf8'))
  return db
}

// Schema objects with whitespace collapsed, so fixtures can be formatted for reading.
const schema = (db: Database.Database) =>
  db
    .prepare<[], { type: string; name: string; sql: string | null }>(
      'SELECT type, name, sql FROM sqlite_master ORDER BY type, name'
    )
    .all()
    .map((entry) => ({ ...entry, sql: entry.sql?.replace(/\s+/g, ' ').replace(/\( /g, '(') }))

const userTables = (db: Database.Database) =>
  db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    .all()
    .map(({ name }) => name)

const rows = (db: Database.Database, table: string) =>
  db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all() as Record<string, unknown>[]

const pick = (row: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, row[key]]))

test('keeps a fixture for every schema version an older install can be on', () => {
  assert.deepEqual(
    fixtures.map(({ version }) => version),
    Array.from({ length: migrations.length - 1 }, (_, index) => index + 1),
    'add src/core/storage/__fixtures__/schema-v<N>.sql when releasing version N'
  )
})

for (const { file, version } of fixtures) {
  test(`${basename(file)} matches what migrations 1-${version} create`, () => {
    const fixture = loadFixture(file)
    const migrated = new Database(':memory:')
    try {
      migrate(migrated, migrations.slice(0, version))
      assert.equal(fixture.pragma('user_version', { simple: true }), version)
      assert.deepEqual(schema(fixture), schema(migrated))
    } finally {
      fixture.close()
      migrated.close()
    }
  })

  test(`${basename(file)} upgrades to the latest version without losing rows`, () => {
    const db = loadFixture(file)
    try {
      const before = Object.fromEntries(userTables(db).map((table) => [table, rows(db, table)]))
      assert.ok(
        Object.values(before).some((data) => data.length > 0),
        'fixture has data'
      )

      migrate(db)
      assert.equal(db.pragma('user_version', { simple: true }), migrations.length)
      // Added columns take their declared defaults, so old rows keep their values.
      for (const [table, data] of Object.entries(before)) {
        assert.deepEqual(
          rows(db, table).map((row) => pick(row, Object.keys(data[0] ?? {}))),
          data,
          table
        )
      }
      assert.deepEqual(
        rows(db, 'tasks').map((row) => pick(row, ['template', 'request'])),
        before.tasks?.map(() => ({ template: 'weekly_report', request: '' }))
      )
      assert.deepEqual(db.pragma('foreign_key_check'), [])
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
      assert.throws(() => db.exec('DELETE FROM task_events'), /append-only/)
    } finally {
      db.close()
    }
  })
}
