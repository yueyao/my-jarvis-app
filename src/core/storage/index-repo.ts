import type Database from 'better-sqlite3'
import type { SearchDocsOutput } from '../../shared/document-results.ts'
import type { ExtractedDocument } from '../indexer/extractors/index.ts'
import { indexTerms, matchExpression, normalizeText } from '../indexer/tokenizer.ts'

interface Metadata {
  path: string
  stamp: string
  digest: string
  reason: string | null
}

interface Part {
  kind: 'line' | 'page'
  position: number
  text: string
}

function writer(db: Database.Database, workspaceId: string) {
  const forget = db.prepare(
    'DELETE FROM indexed_files WHERE workspace_id = ? AND relative_path = ?'
  )
  const clear = db.prepare('DELETE FROM file_index WHERE workspace_id = ? AND relative_path = ?')
  const save = db.prepare('INSERT INTO indexed_files VALUES (?, ?, ?, ?, ?)')
  const insert = db.prepare('INSERT INTO passage_search (terms, body) VALUES (?, ?)')
  const locate = db.prepare(`
    INSERT INTO file_index (workspace_id, relative_path, location_kind, start_position, end_position, passage_id)
    VALUES (?, ?, ?, ?, ?, ?)`)
  const remove = (path: string) => {
    clear.run(workspaceId, path)
    forget.run(workspaceId, path)
  }
  const replace = db.transaction((file: Omit<Metadata, 'reason'>, source: ExtractedDocument) => {
    remove(file.path)
    const reason = 'reason' in source ? source.reason : null
    save.run(workspaceId, file.path, file.stamp, file.digest, reason)
    if ('reason' in source) return
    for (const [offset, text] of source.parts.entries()) {
      const result = insert.run(indexTerms(text), text)
      locate.run(
        workspaceId,
        file.path,
        source.kind,
        offset + 1,
        offset + 1,
        result.lastInsertRowid
      )
    }
  })
  const touch = db.prepare(
    'UPDATE indexed_files SET stamp = ? WHERE workspace_id = ? AND relative_path = ?'
  )
  const discard = db.transaction(remove)
  return {
    replace: (file: Omit<Metadata, 'reason'>, source: ExtractedDocument) =>
      replace.immediate(file, source),
    remove: (path: string) => discard.immediate(path),
    touch: (path: string, stamp: string) => touch.run(stamp, workspaceId, path)
  }
}

function searcher(db: Database.Database, workspaceId: string) {
  type Match = SearchDocsOutput['matches'][number]
  const select = `
    SELECT relative_path AS path, start_position AS line, body AS text
    FROM file_index JOIN passage_search ON passage_search.rowid = passage_id
    WHERE workspace_id = ?`
  const order = ' ORDER BY relative_path, start_position'
  const fullText = db.prepare<[string, string], Match>(
    select + ' AND passage_search MATCH ?' + order
  )
  const literal = db.prepare<[string], Match>(select + order)
  const unsupported = db.prepare<[string], { path: string; reason: string }>(`
    SELECT relative_path AS path, reason FROM indexed_files
    WHERE workspace_id = ? AND reason IS NOT NULL ORDER BY relative_path`)

  return (query: string, limit: number): SearchDocsOutput => {
    const expression = matchExpression(query)
    const needle = normalizeText(query)
    // Punctuation-only queries have no FTS terms. Retain literal matching for them.
    const candidates = expression
      ? fullText.iterate(workspaceId, expression)
      : literal.iterate(workspaceId)
    const matches: Match[] = []
    const skipped = unsupported.all(workspaceId)
    let truncated = skipped.length > 0
    for (const candidate of candidates) {
      if (!normalizeText(candidate.text).includes(needle)) continue
      if (matches.length === limit) {
        truncated = true
        break
      }
      matches.push(candidate)
    }
    return { matches, unsupported: skipped, truncated }
  }
}

export function createIndexRepository(db: Database.Database, workspaceId: string) {
  const workspace = db
    .prepare<[string], { path: string }>('SELECT path FROM workspaces WHERE id = ?')
    .get(workspaceId)
  if (!workspace) throw new RangeError('Unknown workspace')
  const metadata = db.prepare<[string], Metadata>(`
    SELECT relative_path AS path, stamp, digest, reason FROM indexed_files WHERE workspace_id = ?`)
  const range = db.prepare<[string, string, number, number], Part>(`
    SELECT location_kind AS kind, start_position AS position, body AS text
    FROM file_index JOIN passage_search ON passage_search.rowid = passage_id
    WHERE workspace_id = ? AND relative_path = ? AND start_position BETWEEN ? AND ?
    ORDER BY start_position`)
  return {
    root: workspace.path,
    files: () => metadata.all(workspaceId),
    ...writer(db, workspaceId),
    search: searcher(db, workspaceId),
    parts: (path: string, start: number, end: number) => range.all(workspaceId, path, start, end)
  }
}

export type IndexRepository = ReturnType<typeof createIndexRepository>
