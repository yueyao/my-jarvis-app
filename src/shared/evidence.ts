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
  type Observation = { text: string; truncated: boolean }
  const files = new Map<string, Map<number, Observation>>()

  function add(path: string, line: number, text: string, truncated: boolean) {
    const lines = files.get(path) ?? new Map<number, Observation>()
    lines.set(line, { text, truncated })
    files.set(path, lines)
  }

  function record(payload: unknown) {
    const observed = observation.safeParse(payload).data
    if (!observed) return
    if (observed.name === 'search_docs') {
      for (const match of observed.result.matches)
        add(match.path, match.line, match.text, observed.result.truncated)
      return
    }
    const chunk = observed.result
    if (!chunk.supported) return
    const lines = chunk.text.split(/\r?\n/)
    if (lines.length !== chunk.end - chunk.start + 1) return
    lines.forEach((text, offset) => add(chunk.path, chunk.start + offset, text, chunk.truncated))
  }

  function excerpt(citation: Citation): string | null {
    const pdf = citation.path.toLowerCase().endsWith('.pdf')
    if ((citation.kind === 'page') !== pdf) return null
    const lines = files.get(citation.path)
    if (!lines || citation.end - citation.start + 1 > lines.size) return null
    const result = []
    for (let line = citation.start; line <= citation.end; line += 1) {
      const text = lines.get(line)?.text
      if (text === undefined || (pdf && !text.trim())) return null
      result.push(text)
    }
    return result.some((line) => line.trim()) ? result.join('\n') : null
  }

  function matches(path: string, position: number, current: string): boolean {
    const saved = files.get(path)?.get(position)
    if (!saved) return false
    // A clipped search result may be a window in the middle of a long page.
    return saved.truncated && saved.text.length > 0
      ? current.includes(saved.text)
      : current === saved.text
  }

  return { record, excerpt, matches }
}
