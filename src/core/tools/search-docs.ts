import { readFileSync } from 'node:fs'
import { resolveWorkspacePath } from '../delivery/path-guard.ts'
import { searchDocsOutput, type SearchDocsOutput } from './contracts.ts'
import { listFiles } from './list-files.ts'

const maximumFilesScanned = 200
const maximumLineLength = 500

/**
 * Case-insensitive substring search across Markdown and plain text, one result per
 * matching line. PDFs are reported as unsupported rather than silently skipped.
 */
export function searchDocs(
  workspace: string,
  options: { query: string; limit: number }
): SearchDocsOutput {
  const needle = options.query.toLowerCase()
  const matches: SearchDocsOutput['matches'] = []
  const unsupported: SearchDocsOutput['unsupported'] = []
  const { files } = listFiles(workspace, { limit: maximumFilesScanned })

  for (const file of files) {
    if (file.kind === 'pdf') {
      unsupported.push({ path: file.path, reason: 'PDF search is planned for week 5' })
      continue
    }
    if (matches.length >= options.limit) break
    collectMatches(workspace, file.path, needle, options.limit - matches.length, matches)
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
    const position = line.toLowerCase().indexOf(needle)
    if (position === -1) continue
    matches.push({
      path,
      line: index + 1,
      text: line.length > maximumLineLength ? `${line.slice(0, maximumLineLength)}…` : line
    })
  }
}

export const searchDocsOutputSchema = searchDocsOutput
