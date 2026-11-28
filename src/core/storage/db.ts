import Database from 'better-sqlite3'

export function openDatabase(filename: string): Database.Database {
  const db = new Database(filename)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY,
          path TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );
      `)
    })()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
