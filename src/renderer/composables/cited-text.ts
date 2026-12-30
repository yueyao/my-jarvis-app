import { citationMatches } from '../../shared/agent-templates.ts'
import { citationLabel } from '../../shared/evidence.ts'

interface TextPart {
  key: number
  text: string
  target: string | null
  style: 'plain' | 'strong' | 'code'
}

// Character offsets identify repeated references within the immutable draft text.
function formatted(part: TextPart): TextPart[] {
  if (part.target) return [part]
  const spans: TextPart[] = []
  let cursor = 0
  for (const match of part.text.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`/g)) {
    if (cursor < match.index)
      spans.push({ ...part, key: part.key + cursor, text: part.text.slice(cursor, match.index) })
    spans.push({
      ...part,
      key: part.key + match.index,
      style: match[1] ? 'strong' : 'code',
      text: match[1] ?? match[2] ?? ''
    })
    cursor = match.index + match[0].length
  }
  if (cursor < part.text.length)
    spans.push({ ...part, key: part.key + cursor, text: part.text.slice(cursor) })
  return spans
}

function partsOf(line: string) {
  const parts: TextPart[] = []
  let cursor = 0
  for (const { citation, raw, offset } of citationMatches(line)) {
    if (cursor < offset)
      parts.push({ style: 'plain', key: cursor, text: line.slice(cursor, offset), target: null })
    const { path, kind, position: start, end } = citation
    parts.push({
      style: 'plain',
      key: offset,
      text: raw,
      target: citationLabel({ path, kind, start, end })
    })
    cursor = offset + raw.length
  }
  if (cursor < line.length)
    parts.push({ style: 'plain', key: cursor, text: line.slice(cursor), target: null })
  return parts
}

export function citedLines(text: string, headings = true) {
  return text.split(/\r?\n/).map((line, row) => {
    const heading = headings && /^#{1,2}\s+/.test(line)
    const bullet = headings && /^[-*+]\s+/.test(line)
    const parts = partsOf(heading || bullet ? line.replace(/^(?:#{1,2}|[-*+])\s+/, '') : line)
    return { key: row, heading, bullet, parts: headings ? parts.flatMap(formatted) : parts }
  })
}
