import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HostMessage } from '../../shared/host-protocol.ts'
import { createHostSupervisor, HostUnavailableError, type HostProcess } from './host-supervisor.ts'

class FakeHost implements HostProcess {
  readonly sent: unknown[] = []
  killed = false
  private messageListener: (message: unknown) => void = () => undefined
  private exitListener: (code: number) => void = () => undefined

  postMessage(message: unknown): void {
    this.sent.push(message)
  }
  onMessage(listener: (message: unknown) => void): void {
    this.messageListener = listener
  }
  onExit(listener: (code: number) => void): void {
    this.exitListener = listener
  }
  kill(): void {
    this.killed = true
    this.exitListener(0)
  }
  emit(message: unknown): void {
    this.messageListener(message)
  }
  crash(code: number): void {
    this.exitListener(code)
  }
}

function supervisor(readyTimeoutMs = 1_000) {
  const hosts: FakeHost[] = []
  const received: HostMessage[] = []
  const crashes: number[] = []
  const instance = createHostSupervisor({
    spawn: () => {
      const host = new FakeHost()
      hosts.push(host)
      return host
    },
    onMessage: (message) => received.push(message),
    onCrash: (code) => crashes.push(code),
    readyTimeoutMs
  })
  return { instance, hosts, received, crashes }
}

const start = {
  v: 1,
  type: 'start',
  taskId: 'task-1',
  workspace: '/synthetic/workspace',
  template: 'weekly_report',
  request: 'Summarize.',
  apiKey: 'sk-synthetic'
} as const

test('starts the host on first use and sends only after the ready handshake', async () => {
  const { instance, hosts } = supervisor()
  assert.equal(instance.state(), 'stopped')
  const sending = instance.send(start)
  assert.equal(instance.state(), 'starting')
  assert.equal(hosts.length, 1)
  assert.deepEqual(hosts[0]?.sent, [])

  hosts[0]?.emit({ v: 1, type: 'ready' })
  await sending
  assert.equal(instance.state(), 'ready')
  assert.deepEqual(hosts[0]?.sent, [start])

  await instance.send({ v: 1, type: 'cancel', taskId: 'task-1' })
  assert.equal(hosts.length, 1, 'a ready host is reused')
})

test('forwards valid host messages and drops ones from another protocol', async () => {
  const { instance, hosts, received } = supervisor()
  const ready = instance.ensureStarted()
  hosts[0]?.emit({ v: 1, type: 'ready' })
  await ready

  hosts[0]?.emit({ v: 2, type: 'event', taskId: 'task-1', sequence: 3 })
  hosts[0]?.emit({ v: 1, type: 'event', taskId: 'task-1', sequence: 0 })
  hosts[0]?.emit('not an object')
  hosts[0]?.emit({ v: 1, type: 'event', taskId: 'task-1', sequence: 3 })
  assert.deepEqual(received, [{ v: 1, type: 'event', taskId: 'task-1', sequence: 3 }])
})

test('rejects malformed requests before touching the host', async () => {
  const { instance, hosts } = supervisor()
  await assert.rejects(instance.send({ ...start, apiKey: '' }))
  await assert.rejects(instance.send({ ...start, v: 2 } as never))
  assert.equal(hosts.length, 0)
})

test('reports a crash, stays usable and starts a fresh host on the next request', async () => {
  const { instance, hosts, crashes } = supervisor()
  const first = instance.ensureStarted()
  hosts[0]?.emit({ v: 1, type: 'ready' })
  await first

  hosts[0]?.crash(137)
  assert.deepEqual(crashes, [137])
  assert.equal(instance.state(), 'stopped')

  const sending = instance.send(start)
  assert.equal(hosts.length, 2)
  hosts[1]?.emit({ v: 1, type: 'ready' })
  await sending
  assert.deepEqual(hosts[1]?.sent, [start])
})

test('fails a start that never becomes ready and kills that host', async () => {
  const { instance, hosts, crashes } = supervisor(10)
  await assert.rejects(instance.ensureStarted(), HostUnavailableError)
  assert.equal(hosts[0]?.killed, true)
  assert.deepEqual(crashes, [], 'a kill the supervisor asked for is not a crash')
  assert.equal(instance.state(), 'stopped')
})

test('a host that exits during startup rejects the waiting request', async () => {
  const { instance, hosts, crashes } = supervisor()
  const sending = instance.send(start)
  hosts[0]?.crash(1)
  await assert.rejects(sending, /exited with code 1/)
  assert.deepEqual(crashes, [1])
})

test('rejects overlapping starts until the active task finishes, including during startup', async () => {
  const { instance, hosts } = supervisor()
  const first = instance.send(start)
  await assert.rejects(instance.send({ ...start, taskId: 'task-2' }), /busy/)
  hosts[0]?.emit({ v: 1, type: 'ready' })
  await first
  await assert.rejects(instance.send(start), /busy/)
  hosts[0]?.emit({ v: 1, type: 'finished', taskId: 'other-task', outcome: 'failed' })
  await assert.rejects(instance.send(start), /busy/)
  hosts[0]?.emit({ v: 1, type: 'finished', taskId: start.taskId, outcome: 'awaiting_approval' })
  await instance.send({ ...start, taskId: 'task-2' })
  assert.equal(hosts[0]?.sent.length, 2)
})

test('releases a start reservation when startup fails or the host reports a run error', async () => {
  const { instance, hosts } = supervisor()
  const first = instance.send(start)
  hosts[0]?.crash(1)
  await assert.rejects(first, HostUnavailableError)
  const second = instance.send(start)
  hosts[1]?.emit({ v: 1, type: 'ready' })
  await second
  hosts[1]?.emit({ v: 1, type: 'error', taskId: start.taskId, code: 'run_failed' })
  await instance.send({ ...start, taskId: 'task-2' })
  assert.equal(hosts[1]?.sent.length, 2)
})

test('shutdown asks the host to stop, kills it and is not reported as a crash', async () => {
  const { instance, hosts, crashes } = supervisor()
  instance.shutdown()
  assert.equal(hosts.length, 0, 'shutdown without a host is a no-op')

  const ready = instance.ensureStarted()
  hosts[0]?.emit({ v: 1, type: 'ready' })
  await ready
  instance.shutdown()
  assert.deepEqual(hosts[0]?.sent, [{ v: 1, type: 'shutdown' }])
  assert.equal(hosts[0]?.killed, true)
  assert.deepEqual(crashes, [])
  assert.equal(instance.state(), 'stopped')
})
