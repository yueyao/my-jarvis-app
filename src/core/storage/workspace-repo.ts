import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { Workspace } from '../../shared/domain-types'

export function createWorkspaceRepository(db: Database.Database) {
  const list = db.prepare<[], Workspace>(
    'SELECT id, path, created_at AS createdAt FROM workspaces ORDER BY created_at DESC, id'
  )
  const save = db.prepare<[string, string, string], Workspace>(`
    INSERT INTO workspaces (id, path, created_at) VALUES (?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET path = excluded.path
    RETURNING id, path, created_at AS createdAt
  `)

  return {
    list: () => list.all(),
    save(directory: string): Workspace {
      const workspace = save.get(randomUUID(), directory, new Date().toISOString())
      if (!workspace) throw new Error('SQLite did not return the saved workspace')
      return workspace
    }
  }
}
