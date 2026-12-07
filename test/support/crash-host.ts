import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../src/core/storage/workspace-repo.ts'

// Test-only host for T6. It never ships: it lives under test/support, takes the
// database path and the crash point as arguments, and exits with status 17 to
// simulate a process that died without updating the task status.
const [filename, crashPoint] = process.argv.slice(2)
if (!filename || !crashPoint) throw new Error('usage: crash-host.ts <database> <crash-point>')

const directory = mkdtempSync(join(tmpdir(), 'jarvis-crash-workspace-'))
const db = openDatabase(filename)
const workspace = createWorkspaceRepository(db).save(directory)
const tasks = createTaskRepository(db)
const task = tasks.create(workspace.id)

tasks.transition(task.id, 'RUNNING')
tasks.appendEvent(task.id, 'step_started', { step: 1 })
tasks.appendEvent(task.id, 'model_text', { step: 1, text: 'Crashing on purpose.' })

if (Number(crashPoint) <= 4) process.exit(17)

db.close()
