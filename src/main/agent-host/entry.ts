import { createDeepSeekProvider } from '../../core/llm/deepseek'
import { createHostSession, type HostSessionOptions } from '../../core/agent/host-session'
import { openDatabase } from '../../core/storage/db'
import { createTaskRepository } from '../../core/storage/task-repo'
import { hostProtocolVersion, hostRequestSchema } from '../../shared/host-protocol'

declare const __JARVIS_TEST_BUILD__: boolean
declare const __JARVIS_TEST_PROVIDER__: HostSessionOptions['provider']

// Agent host entry (ADR-0003), forked by main as a utilityProcess. It only wires
// dependencies; the request handling lives in core/agent/host-session.ts.
const [databaseFile] = process.argv.slice(2)
if (!databaseFile) throw new Error('The Agent host needs the database path')

const db = openDatabase(databaseFile)
const port = process.parentPort
const session = createHostSession({
  tasks: createTaskRepository(db),
  provider: __JARVIS_TEST_BUILD__
    ? __JARVIS_TEST_PROVIDER__
    : (apiKey) => createDeepSeekProvider({ apiKey }),
  emit: (message) => port.postMessage(message)
})

function exit(code: number): never {
  db.close()
  process.exit(code)
}

port.on('message', ({ data }) => {
  const request = hostRequestSchema.safeParse(data)
  if (!request.success) {
    session.rejectBadMessage()
    return
  }
  session.handle(request.data).then(
    () => {
      if (request.data.type === 'shutdown') exit(0)
    },
    () => exit(1)
  )
})

port.postMessage({ v: hostProtocolVersion, type: 'ready' })
