import { readFileSync } from 'node:fs'
import type { IndexRepository } from '../storage/index-repo.ts'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import {
  type RetrievalBudget,
  fileKindFor,
  readChunkInput,
  readChunkOutput,
  type ReadChunkOutput
} from './contracts.ts'

const maximumLines = 400
const maximumCharacters = 24000

type Request = { path: string; start: number; end: number }

function indexedRange(
  index: IndexRepository,
  { path, start, end }: Request,
  budget: RetrievalBudget = { characters: maximumCharacters, parts: maximumLines }
): ReadChunkOutput {
  const reason = index.files().find((file) => file.path === path)?.reason
  if (reason) return { supported: false, path, reason }
  const parts = index.parts(path, start, Math.min(end, start + budget.parts - 1))
  if (!parts.length) throw new RangeError('No indexed line or page at this position')
  const lines: string[] = []
  let remaining = maximumCharacters
  let clipped = false
  for (const part of parts) {
    if (part.position !== start + lines.length) throw new RangeError('Incomplete index')
    const text = part.text.slice(0, budget.characters)
    if (text.length > remaining) break
    if (text.length < part.text.length) clipped = true
    lines.push(text)
    remaining -= text.length + 1
  }
  const last = start + lines.length - 1
  return {
    supported: true,
    path,
    start,
    end: last,
    text: lines.join('\n'),
    truncated: last < end || clipped
  }
}

/** Positions are one-based and inclusive. The extension determines the unit. */
export function readChunk(
  workspace: string,
  request: Request,
  index?: IndexRepository,
  budget?: RetrievalBudget
): ReadChunkOutput {
  const { path, start, end } = readChunkInput.parse(request)
  if (end < start) throw new RangeError('read_chunk end must not precede start')
  const kind = fileKindFor(path)
  if (kind === null) throw new RangeError('read_chunk only accepts Markdown, text or PDF files')
  if (index) {
    resolveWorkspacePath(workspace, path)
    return indexedRange(index, request, budget)
  }
  if (kind === 'pdf') {
    return { supported: false, path, reason: 'PDF reading is planned for week 5' }
  }

  const absolute = resolveWorkspacePath(workspace, path)
  const lines = readFileSync(absolute, 'utf8').split(/\r?\n/)
  const clampedEnd = Math.min(end, start + maximumLines - 1, lines.length)
  if (start > lines.length) throw new RangeError('read_chunk start is past the end of the file')
  return {
    supported: true,
    path,
    start,
    end: clampedEnd,
    text: lines.slice(start - 1, clampedEnd).join('\n'),
    truncated: clampedEnd < end
  }
}

export const readChunkOutputSchema = readChunkOutput
