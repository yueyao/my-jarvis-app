import { createHash } from 'node:crypto'
import { readWorkspaceFile } from './read-file.ts'
import { stat } from 'node:fs/promises'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import type { IndexRepository } from '../storage/index-repo.ts'
import type { FileKind } from '../tools/contracts.ts'
import { listFiles, maximumFiles } from '../tools/list-files.ts'
import { extractDocument } from './extractors/index.ts'

type IndexedFile = ReturnType<IndexRepository['files']>[number]

async function fingerprint(file: string) {
  const info = await stat(file, { bigint: true })
  if (!info.isFile()) throw new RangeError('Expected a regular file')
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

async function syncFile(
  index: IndexRepository,
  file: { path: string; kind: FileKind },
  previous: IndexedFile | undefined
) {
  const { path, kind } = file
  const absolute = resolveWorkspacePath(index.root, path)
  const stamp = await fingerprint(absolute)
  if (previous?.stamp === stamp) return false

  const bytes = await readWorkspaceFile(index.root, path)
  const digest = createHash('sha256').update(bytes).digest('hex')
  const source = previous?.digest === digest ? null : await extractDocument(kind, bytes)
  if ((await fingerprint(resolveWorkspacePath(index.root, path))) !== stamp) {
    throw new RangeError('The file changed while indexing')
  }
  if (source) index.replace({ path, stamp, digest }, source)
  else index.touch(path, stamp)
  return source !== null
}

// The host is the single index writer. Do not hold a SQLite write transaction
// during extraction. If a sync fails, the caller must not serve cached results.
export async function syncWorkspace(index: IndexRepository) {
  const { files, truncated } = listFiles(index.root, { limit: maximumFiles })
  const remaining = new Map(index.files().map((file) => [file.path, file]))
  let updated = 0
  for (const file of files) {
    if (await syncFile(index, file, remaining.get(file.path))) updated += 1
    remaining.delete(file.path)
  }
  for (const path of remaining.keys()) index.remove(path)
  return { updated, removed: remaining.size, truncated }
}
