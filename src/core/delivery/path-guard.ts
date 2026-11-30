import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export function canonicalizeWorkspace(directory: string): string {
  const path = realpathSync(directory)
  if (!statSync(path).isDirectory()) {
    throw new RangeError('The workspace must be a directory')
  }
  return path
}

export function resolveWorkspacePath(workspace: string, workspaceRelativePath: string): string {
  if (isAbsolute(workspaceRelativePath) || workspaceRelativePath.split(sep).includes('..')) {
    throw new RangeError('The requested path must be relative to the workspace')
  }
  if (canonicalizeWorkspace(workspace) !== workspace) {
    throw new RangeError('The authorized workspace path has changed')
  }

  const target = realpathSync(resolve(workspace, workspaceRelativePath))
  const fromWorkspace = relative(workspace, target)
  if (fromWorkspace === '..' || fromWorkspace.startsWith(`..${sep}`) || isAbsolute(fromWorkspace)) {
    throw new RangeError('The requested path is outside the workspace')
  }
  return target
}
