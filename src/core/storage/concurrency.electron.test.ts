import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { busyTimeoutMs, openDatabase } from './db.ts'
import { createWorkspaceRepository } from './workspace-repo.ts'

const holder = new URL('../../../test/support/sqlite-lock-holder.ts', import.meta.url).pathname

test('a second connection waits for the other writer instead of failing with SQLITE_BUSY', async (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'jarvis-wal-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const filename = join(directory, 'jarvis.sqlite')
  openDatabase(filename).close()

  const electron = process.env.ELECTRON_EXEC_PATH
  if (!electron) throw new Error('ELECTRON_EXEC_PATH is not set')
  const child = spawn(electron, ['--experimental-strip-types', holder, filename, '300'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'inherit']
  })
  const exited = once(child, 'exit')
  // Wait until the other connection actually holds the write lock.
  for await (const chunk of child.stdout) {
    if (String(chunk).includes('locked')) break
  }

  const db = openDatabase(filename)
  try {
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal')
    assert.equal(db.pragma('busy_timeout', { simple: true }), busyTimeoutMs)
    const workspace = createWorkspaceRepository(db).save('/synthetic/second-writer')
    assert.equal(workspace.path, '/synthetic/second-writer')
  } finally {
    db.close()
  }
  const [code] = (await exited) as [number]
  assert.equal(code, 0)
})
