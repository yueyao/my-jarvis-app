import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import { fileKindFor, listFilesOutput, type ListFilesOutput } from './contracts.ts'

export const maximumFiles = 500
const ignoredDirectories = new Set(['.git', 'node_modules', '.DS_Store'])

function toWorkspaceRelative(workspace: string, path: string): string {
  return relative(workspace, path).split(sep).join('/')
}

/**
 * Lists searchable files under an optional subdirectory. Symlinks are not followed,
 * so a workspace cannot be used to escape itself through a link.
 */
export function listFiles(
  workspace: string,
  options: { directory?: string; limit: number }
): ListFilesOutput {
  const start = resolveWorkspacePath(workspace, options.directory || '.')
  if (!statSync(start).isDirectory()) {
    throw new RangeError('list_files expects a directory')
  }

  const found: ListFilesOutput['files'] = []
  const truncated = walk(start, found, { workspace, limit: options.limit })
  return { files: found.sort((a, b) => a.path.localeCompare(b.path)), truncated }
}

function walk(
  root: string,
  found: ListFilesOutput['files'],
  options: { workspace: string; limit: number }
): boolean {
  const pending = [root]
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) break
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (found.length >= options.limit) return true
      if (entry.isSymbolicLink() || ignoredDirectories.has(entry.name)) continue
      const absolute = join(current, entry.name)
      if (entry.isDirectory()) {
        pending.push(absolute)
        continue
      }
      if (!entry.isFile()) continue
      const kind = fileKindFor(entry.name)
      if (kind) found.push({ path: toWorkspaceRelative(options.workspace, absolute), kind })
    }
  }
  return false
}

export const listFilesOutputSchema = listFilesOutput
