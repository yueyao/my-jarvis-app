import { citationMatches } from '../../shared/agent-templates.ts'
import { citationLabel } from '../../shared/evidence.ts'

interface TextPart {
  key: number
  text: string
  target: string | null
}

// Character offsets identify repeated references within the immutable draft text.
function partsOf(line: string) {
  const parts: TextPart[] = []
  let cursor = 0
  for (const { citation, raw, offset } of citationMatches(line)) {
    if (cursor < offset) parts.push({ key: cursor, text: line.slice(cursor, offset), target: null })
    const { path, kind, position: start, end } = citation
    parts.push({ key: offset, text: raw, target: citationLabel({ path, kind, start, end }) })
    cursor = offset + raw.length
  }
  if (cursor < line.length) parts.push({ key: cursor, text: line.slice(cursor), target: null })
  return parts
}

export function citedLines(text: string, headings = true) {
  return text.split(/\r?\n/).map((line, row) => {
    const heading = headings && /^#{1,2}\s+/.test(line)
    return { key: row, heading, parts: partsOf(heading ? line.replace(/^#{1,2}\s+/, '') : line) }
  })
}
