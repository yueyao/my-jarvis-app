import { outputFolder } from '../../shared/delivery.ts'
import { type Dirent, readdirSync, statSync } from 'node:fs'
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

  if (relative(workspace, start).split(sep)[0] === outputFolder)
    return { files: [], truncated: false }
  const found: ListFilesOutput['files'] = []
  const truncated = walk(start, found, { workspace, limit: options.limit })
  return { files: found.sort((a, b) => a.path.localeCompare(b.path)), truncated }
}

function shouldSkip(workspace: string, parent: string, entry: Dirent) {
  return (
    entry.isSymbolicLink() ||
    ignoredDirectories.has(entry.name) ||
    (parent === workspace && entry.name === outputFolder)
  )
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
      if (shouldSkip(options.workspace, current, entry)) continue
      if (found.length >= options.limit) return true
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
