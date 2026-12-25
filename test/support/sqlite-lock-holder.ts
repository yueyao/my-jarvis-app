import Database from 'better-sqlite3'

// Test-only helper: hold a write lock on another connection, the way the Agent host
// does while it appends events, so the parent can check that it waits instead of
// failing with SQLITE_BUSY.
const [filename, holdMs] = process.argv.slice(2)
if (!filename || !holdMs) throw new Error('usage: sqlite-lock-holder.ts <database> <hold-ms>')

const db = new Database(filename)
db.exec('BEGIN IMMEDIATE')
db.prepare("INSERT INTO workspaces (id, path, created_at) VALUES ('held', '/held', 'now')").run()
process.stdout.write('locked\n')
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(holdMs))
db.exec('COMMIT')
db.close()
