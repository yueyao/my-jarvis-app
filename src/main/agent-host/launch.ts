import { app, utilityProcess } from 'electron'
import type { HostProcess } from '../../core/agent/host-supervisor'
import hostEntry from './entry?modulePath'

export const agentHostServiceName = 'My Jarvis Agent Host'

/** Forks the Agent host and adapts it to the supervisor's process interface. */
export function launchAgentHost(databaseFile: string): HostProcess {
  const child = utilityProcess.fork(hostEntry, [databaseFile], {
    serviceName: agentHostServiceName,
    // Host output can include stack traces with local paths; keep it out of release logs.
    stdio: app.isPackaged ? 'ignore' : 'inherit'
  })
  return {
    postMessage: (message) => child.postMessage(message),
    onMessage: (listener) => child.on('message', listener),
    onExit: (listener) => child.on('exit', listener),
    kill: () => {
      child.kill()
    }
  }
}
