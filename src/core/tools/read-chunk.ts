import { readFileSync } from 'node:fs'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import { fileKindFor, readChunkInput, readChunkOutput, type ReadChunkOutput } from './contracts.ts'

const maximumLines = 400

/**
 * Reads line `start` through `end` (1-based, inclusive) of a Markdown or text file.
 * PDFs return a structured "unsupported" result so the model can adapt instead of
 * failing the whole run.
 */
export function readChunk(
  workspace: string,
  request: { path: string; start: number; end: number }
): ReadChunkOutput {
  const { start, end } = readChunkInput.parse(request)
  if (end < start) throw new RangeError('read_chunk end must not precede start')
  const kind = fileKindFor(request.path)
  if (kind === null) {
    throw new RangeError('read_chunk only accepts Markdown, text or PDF files')
  }
  if (kind === 'pdf') {
    return { supported: false, path: request.path, reason: 'PDF reading is planned for week 5' }
  }

  const absolute = resolveWorkspacePath(workspace, request.path)
  const lines = readFileSync(absolute, 'utf8').split(/\r?\n/)
  const clampedEnd = Math.min(end, start + maximumLines - 1, lines.length)
  if (start > lines.length) throw new RangeError('read_chunk start is past the end of the file')
  const selected = lines.slice(start - 1, clampedEnd)

  return {
    supported: true,
    path: request.path,
    start,
    end: start + selected.length - 1,
    text: selected.join('\n'),
    truncated: clampedEnd < end
  }
}

export const readChunkOutputSchema = readChunkOutput
