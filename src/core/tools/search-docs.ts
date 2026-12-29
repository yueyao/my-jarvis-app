import { normalizeText } from '../indexer/tokenizer.ts'
import { readFileSync } from 'node:fs'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import type { IndexRepository } from '../storage/index-repo.ts'
import { searchDocsOutput, type SearchDocsOutput } from './contracts.ts'
import { listFiles } from './list-files.ts'

const maximumFilesScanned = 200
const maximumLineLength = 500

function matchOffset(text: string, query: string) {
  const normalized = normalizeText(text)
  let offset = normalized.indexOf(normalizeText(query))
  if (normalized.length === text.length) return offset
  // NFKC can expand ligatures. Map back to an original grapheme boundary.
  for (const { segment, index } of new Intl.Segmenter().segment(text)) {
    offset -= normalizeText(segment).length
    if (offset < 0) return index
  }
  return 0
}

/**
 * Before indexing is enabled, keep the bounded line search used by week 3 and
 * report PDFs as unsupported. Indexed workspaces receive FTS matches instead.
 */
export function searchDocs(
  workspace: string,
  options: {
    query: string
    limit: number
    index?: IndexRepository
    truncated?: boolean
    characters?: number
  }
): SearchDocsOutput {
  if (options.index) {
    const length = options.characters ?? maximumLineLength
    const result = options.index.search(options.query, options.limit)
    if (options.truncated) result.truncated = true
    for (const match of result.matches) {
      if (match.text.length <= length) continue
      const at = matchOffset(match.text, options.query)
      const start = Math.max(0, at - Math.floor(length / 4))
      match.text = match.text.slice(start, start + length)
      result.truncated = true
    }
    return result
  }
  const matches: SearchDocsOutput['matches'] = []
  const unsupported: SearchDocsOutput['unsupported'] = []
  const { files } = listFiles(workspace, { limit: maximumFilesScanned })

  for (const file of files) {
    if (file.kind === 'pdf') {
      unsupported.push({ path: file.path, reason: 'PDF search is planned for week 5' })
      continue
    }
    if (matches.length >= options.limit) break
    collectMatches(
      workspace,
      file.path,
      options.query.toLowerCase(),
      options.limit - matches.length,
      matches
    )
  }

  return {
    matches,
    unsupported,
    truncated: matches.length >= options.limit || unsupported.length > 0
  }
}

function collectMatches(
  workspace: string,
  path: string,
  needle: string,
  remaining: number,
  matches: SearchDocsOutput['matches']
) {
  const absolute = resolveWorkspacePath(workspace, path)
  const lines = readFileSync(absolute, 'utf8').split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    if (matches.length >= remaining) return
    if (!line.toLowerCase().includes(needle)) continue
    matches.push({
      path,
      line: index + 1,
      text: line.length > maximumLineLength ? `${line.slice(0, maximumLineLength)}…` : line
    })
  }
}

export const searchDocsOutputSchema = searchDocsOutput
