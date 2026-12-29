import { z } from 'zod'
import { parseCitations } from './agent-templates.ts'
import type { Citation } from './citations.ts'
import { readChunkOutput, searchDocsOutput } from './document-results.ts'

export function citationLabel(citation: Citation) {
  const marker = citation.kind === 'line' ? 'L' : 'P'
  const end = citation.end === citation.start ? '' : `-${marker}${citation.end}`
  return `${citation.path}:${marker}${citation.start}${end}`
}

export function citationsIn(...texts: string[]): Citation[] {
  const unique = new Map<string, Citation>()
  for (const text of texts) {
    for (const { path, kind, position, end } of parseCitations(text)) {
      const citation = { path, kind, start: position, end }
      unique.set(citationLabel(citation), citation)
    }
  }
  return [...unique.values()]
}

const observation = z.discriminatedUnion('name', [
  z.object({ ok: z.literal(true), name: z.literal('search_docs'), result: searchDocsOutput }),
  z.object({ ok: z.literal(true), name: z.literal('read_chunk'), result: readChunkOutput })
])

// One instance per run or replay. Use only the observations recorded for that task.
// Never resolve a model-supplied path on disk to verify or display a citation.
export function createEvidence() {
  const files = new Map<string, Map<number, string>>()

  function add(path: string, line: number, text: string) {
    const lines = files.get(path) ?? new Map<number, string>()
    lines.set(line, text)
    files.set(path, lines)
  }

  function record(payload: unknown) {
    const observed = observation.safeParse(payload).data
    if (!observed) return
    if (observed.name === 'search_docs') {
      for (const match of observed.result.matches) add(match.path, match.line, match.text)
      return
    }
    const chunk = observed.result
    if (!chunk.supported) return
    const lines = chunk.text.split(/\r?\n/)
    if (lines.length !== chunk.end - chunk.start + 1) return
    lines.forEach((text, offset) => add(chunk.path, chunk.start + offset, text))
  }

  function excerpt(citation: Citation): string | null {
    if (citation.kind !== 'line') return null
    const lines = files.get(citation.path)
    if (!lines || citation.end - citation.start + 1 > lines.size) return null
    const result = []
    for (let line = citation.start; line <= citation.end; line += 1) {
      const text = lines.get(line)
      if (text === undefined) return null
      result.push(text)
    }
    return result.some((line) => line.trim()) ? result.join('\n') : null
  }

  return { record, excerpt }
}
