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
