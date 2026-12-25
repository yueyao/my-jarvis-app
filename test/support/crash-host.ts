import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runTask } from '../../src/core/agent/run-task.ts'
import { createMockProvider } from '../../src/core/llm/mock-provider.ts'
import { openDatabase } from '../../src/core/storage/db.ts'
import { createTaskRepository } from '../../src/core/storage/task-repo.ts'
import { createWorkspaceRepository } from '../../src/core/storage/workspace-repo.ts'

// T6 base version (docs/testing.md): a test-only host that drives the real core
// runtime and exits the moment event N commits, the way a killed host would. The
// crash point comes from argv; production code has no crash switch.
const [filename, crashAt] = process.argv.slice(2)
if (!filename || !crashAt) throw new Error('usage: crash-host.ts <database> <event-sequence>')

const workspace = mkdtempSync(join(tmpdir(), 'jarvis-crash-workspace-'))
const db = openDatabase(filename)
const tasks = createTaskRepository(db)
const task = tasks.create(
  createWorkspaceRepository(db).save(workspace).id,
  'weekly_report',
  'List the files.'
)

await runTask({
  tasks,
  provider: createMockProvider({
    steps: [{ kind: 'tool_call', name: 'list_files', args: {} }],
    onExhausted: 'repeat-last'
  }),
  workspace,
  taskId: task.id,
  systemPrompt: 'Synthetic crash test.',
  userMessage: 'List the files.',
  onEventAppended: (sequence) => {
    if (sequence >= Number(crashAt)) process.exit(17)
  }
})

// Reaching this line means the crash point was never hit.
process.exit(1)
