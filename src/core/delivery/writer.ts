import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join, relative } from 'node:path'
import type { ArtifactDraft } from '../../shared/agent-events.ts'
import {
  actionHeaders,
  deliveryDirectory,
  outputFolder,
  spreadsheetText
} from '../../shared/delivery.ts'
import { resolveWorkspacePath } from './path-guard.ts'

function actionCsv(actions: ArtifactDraft['actions']) {
  const rows = actions.map(({ task, owner, due }) =>
    [task, owner, due]
      .map((value) => '"' + spreadsheetText(value).replaceAll('"', '""') + '"')
      .join(',')
  )
  return '\uFEFF' + [actionHeaders.join(','), ...rows].join('\r\n') + '\r\n'
}

export const deliveryFiles = {
  write(path: string, text: string) {
    writeFileSync(path, text, { flag: 'wx', mode: 0o600, flush: true })
  },
  rename(from: string, to: string) {
    renameSync(from, to)
  }
}

function requireDirectory(workspace: string, directory: string) {
  const resolved = resolveWorkspacePath(workspace, relative(workspace, directory) || '.')
  const info = lstatSync(directory)
  if (resolved !== directory || !info.isDirectory())
    throw new RangeError('Invalid output directory')
  return [info.dev, info.ino].join(':')
}

function prepareParent(workspace: string) {
  requireDirectory(workspace, workspace)
  const parent = join(workspace, outputFolder)
  if (!lstatSync(parent, { throwIfNoEntry: false })) mkdirSync(parent, { mode: 0o700 })
  requireDirectory(workspace, parent)
  return parent
}

type FilePair = [string, string][]

// A process may have stopped after rename and before SQLite committed. Only
// accept the exact complete pair in that case. Never overwrite unrelated files.
function matchesPublication(workspace: string, target: string, files: FilePair) {
  requireDirectory(workspace, target)
  if (readdirSync(target).length !== files.length) return false
  return files.every(([name, text]) => {
    const path = join(target, name)
    const info = lstatSync(path)
    return (
      info.isFile() &&
      info.size === Buffer.byteLength(text) &&
      readFileSync(path).equals(Buffer.from(text))
    )
  })
}

function artifacts(draft: ArtifactDraft): FilePair {
  return [
    ['报告.md', draft.report],
    ['行动清单.csv', actionCsv(draft.actions)]
  ]
}

// A rejection never creates folders or follows a changed workspace. Only a
// previously published, byte-identical pair can require reconciliation.
export function alreadyPublished(workspace: string, taskId: string, draft: ArtifactDraft) {
  try {
    requireDirectory(workspace, join(workspace, outputFolder))
    return matchesPublication(
      workspace,
      join(workspace, deliveryDirectory(taskId)),
      artifacts(draft)
    )
  } catch {
    return false
  }
}

function checkStaging(workspace: string, stage: string, identity: string) {
  if (requireDirectory(workspace, stage) !== identity) throw new Error('Staging directory changed')
}

export function publishDraft(
  workspace: string,
  taskId: string,
  draft: ArtifactDraft,
  io = deliveryFiles
) {
  const target = join(workspace, deliveryDirectory(taskId))
  const files = artifacts(draft)
  const parent = prepareParent(workspace)
  if (lstatSync(target, { throwIfNoEntry: false })) {
    if (matchesPublication(workspace, target, files)) return
    throw new Error('Output already exists')
  }
  const stage = mkdtempSync(join(parent, '.pending-'))
  const identity = requireDirectory(workspace, stage)
  try {
    for (const [name, text] of files) {
      checkStaging(workspace, stage, identity)
      io.write(join(stage, name), text)
    }
    checkStaging(workspace, stage, identity)
    if (lstatSync(target, { throwIfNoEntry: false })) throw new Error('Output already exists')
    io.rename(stage, target)
  } catch (error) {
    checkStaging(workspace, stage, identity)
    for (const [name] of files) {
      const file = join(stage, name)
      if (lstatSync(file, { throwIfNoEntry: false })) unlinkSync(file)
    }
    rmdirSync(stage)
    throw error
  }
}
