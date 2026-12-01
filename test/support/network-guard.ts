import net from 'node:net'

// T1 (docs/testing.md, R4): scripts/ci/run-tests.mjs preloads this module in every test
// process. Connections may only reach loopback; any other attempt fails the request and,
// even if the code under test swallows that error, fails the test process on exit.
const violations: string[] = []

export function isLoopback(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase()
  return (
    bare === '' ||
    bare === 'localhost' ||
    bare === '::1' ||
    /^(?:::ffff:)?127(?:\.\d{1,3}){3}$/.test(bare)
  )
}

// Returns the requested host, or undefined for local targets (IPC paths, default host).
function requestedHost(args: unknown[]): string | undefined {
  // net.connect() passes its already-normalized arguments as a single array.
  const first: unknown = Array.isArray(args[0]) ? args[0][0] : args[0]
  if (typeof first === 'object' && first !== null) {
    if ('path' in first && typeof first.path === 'string') return undefined
    return 'host' in first && typeof first.host === 'string' ? first.host : undefined
  }
  if (typeof first === 'string' && !/^\d+$/.test(first)) return undefined
  return typeof args[1] === 'string' ? args[1] : undefined
}

function block(target: string): Error {
  violations.push(target)
  return new Error(`Network access blocked in tests: ${target}`)
}

/** Returns and clears recorded violations; only the guard's own tests should call this. */
export function takeViolations(): string[] {
  return violations.splice(0)
}

// http, https and tls open their connections through net.Socket#connect.
type Connect = (this: net.Socket, ...args: unknown[]) => net.Socket
const originalConnect = Reflect.get(net.Socket.prototype, 'connect') as Connect
const guardedConnect: Connect = function (...args) {
  const host = requestedHost(args)
  if (host !== undefined && !isLoopback(host)) {
    const error = block(host)
    process.nextTick(() => this.destroy(error))
    return this
  }
  return originalConnect.apply(this, args)
}
Reflect.set(net.Socket.prototype, 'connect', guardedConnect)

const originalFetch = globalThis.fetch
globalThis.fetch = (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const { hostname, host } = new URL(input instanceof Request ? input.url : input)
  if (!isLoopback(hostname)) return Promise.reject(block(host))
  return originalFetch(input, init)
}

process.on('exit', () => {
  if (!violations.length) return
  process.stderr.write(`Blocked network access during tests: ${violations.join(', ')}\n`)
  process.exitCode = 1
})
