const startupCodes = new Set([
  'SQLITE_BUSY',
  'SQLITE_CANTOPEN',
  'SQLITE_CORRUPT',
  'EACCES',
  'ENOSPC'
])
export function logStartupError(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  console.error(
    'startup_failed',
    typeof code === 'string' && startupCodes.has(code) ? code : 'UNKNOWN'
  )
}

// Agent host lifecycle (ADR-0003). Only the numeric exit code is logged: the host's
// own errors can carry file paths or document text.
export function logAgentHostCrash(exitCode: number) {
  console.error('agent_host_crashed', Number.isInteger(exitCode) ? exitCode : 'UNKNOWN')
}

export function logAgentHostUnavailable() {
  console.error('agent_host_unavailable')
}
