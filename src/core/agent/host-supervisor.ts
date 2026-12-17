import {
  hostMessageSchema,
  hostProtocolVersion,
  hostRequestSchema,
  type HostMessage,
  type HostRequest
} from '../../shared/host-protocol.ts'

/** The slice of Electron's UtilityProcess the supervisor needs; injected for tests. */
export interface HostProcess {
  postMessage(message: unknown): void
  onMessage(listener: (message: unknown) => void): void
  onExit(listener: (code: number) => void): void
  kill(): void
}

export type HostState = 'stopped' | 'starting' | 'ready'

export interface HostSupervisorOptions {
  spawn: () => HostProcess
  onMessage: (message: HostMessage) => void
  /** Unexpected exits only; a kill() requested by main is not reported. */
  onCrash?: (code: number) => void
  readyTimeoutMs?: number
}

export class HostUnavailableError extends Error {
  constructor(reason: string) {
    super(`Agent host unavailable: ${reason}`)
    this.name = 'HostUnavailableError'
  }
}

interface Running {
  process: HostProcess
  ready: Promise<void>
  stopping: boolean
}

/**
 * Main-process side of ADR-0003: starts the Agent host on demand, waits for its
 * ready handshake, validates every message in both directions, and treats any exit
 * it did not ask for as a crash. After a crash the next request starts a new host.
 */
export function createHostSupervisor(options: HostSupervisorOptions) {
  const readyTimeoutMs = options.readyTimeoutMs ?? 10_000
  let running: Running | null = null
  let state: HostState = 'stopped'
  let activeTaskId: string | null = null

  function launch(): Running {
    const child = options.spawn()
    let markReady: () => void = () => undefined
    let markFailed: (error: Error) => void = () => undefined
    const ready = new Promise<void>((resolve, reject) => {
      markReady = resolve
      markFailed = reject
    })
    const current: Running = { process: child, ready, stopping: false }
    const timer = setTimeout(() => {
      markFailed(new HostUnavailableError('no ready message'))
      stop(current)
    }, readyTimeoutMs)

    child.onMessage((raw) => {
      const parsed = hostMessageSchema.safeParse(raw)
      // A host speaking another protocol is ignored rather than trusted.
      if (!parsed.success) return
      if (running !== current) return
      if (parsed.data.type === 'ready') {
        clearTimeout(timer)
        state = 'ready'
        markReady()
        return
      }
      if (
        (parsed.data.type === 'finished' || parsed.data.type === 'error') &&
        parsed.data.taskId === activeTaskId
      ) {
        activeTaskId = null
      }
      options.onMessage(parsed.data)
    })
    child.onExit((code) => {
      clearTimeout(timer)
      markFailed(new HostUnavailableError(`exited with code ${code}`))
      if (running === current) {
        running = null
        state = 'stopped'
        activeTaskId = null
      }
      if (!current.stopping) options.onCrash?.(code)
    })
    // Rejections are delivered to whoever awaits ensureStarted; avoid an unhandled one.
    ready.catch(() => undefined)
    return current
  }

  function stop(target: Running): void {
    target.stopping = true
    target.process.kill()
  }

  async function ensureStarted(): Promise<void> {
    if (!running) {
      state = 'starting'
      running = launch()
    }
    await running.ready
  }

  return {
    state: (): HostState => state,
    ensureStarted,
    /** Validates and sends one request, starting the host first if needed. */
    async send(request: HostRequest): Promise<void> {
      const parsed = hostRequestSchema.parse(request)
      if (parsed.type !== 'start') {
        await ensureStarted()
        if (!running) throw new HostUnavailableError('stopped while starting')
        running.process.postMessage(parsed)
        return
      }
      if (activeTaskId) throw new HostUnavailableError('busy')
      activeTaskId = parsed.taskId
      try {
        await ensureStarted()
        if (!running) throw new HostUnavailableError('stopped while starting')
        running.process.postMessage(parsed)
      } catch (error) {
        if (activeTaskId === parsed.taskId) activeTaskId = null
        throw error
      }
    },
    /** Asks the host to stop its run and exit, then kills it regardless. */
    shutdown(): void {
      if (!running) return
      const target = running
      target.process.postMessage({ v: hostProtocolVersion, type: 'shutdown' })
      stop(target)
    }
  }
}
