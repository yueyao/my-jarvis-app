import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { resolve } from 'node:path'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'

export async function readWorkspaceFile(workspace: string, path: string) {
  const absolute = resolveWorkspacePath(workspace, path)
  if (absolute !== resolve(workspace, path)) throw new RangeError('Expected a direct file path')
  const handle = await open(
    absolute,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw new RangeError('Expected a regular file')
    const result = await handle.readFile()
    if (resolveWorkspacePath(workspace, path) !== absolute) throw new RangeError('File changed')
    return result
  } finally {
    await handle.close()
  }
}
