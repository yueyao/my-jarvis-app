import Database from 'better-sqlite3'
import { taskStatuses } from '../../shared/domain-types.ts'

export type Migration = (db: Database.Database) => void

// Append new steps; never edit or reorder released ones. All pending steps share one
// transaction, so a step that rebuilds a table uses PRAGMA defer_foreign_keys.
export const migrations: readonly Migration[] = [
  // Version 1 keeps IF NOT EXISTS so unversioned week-1 databases are adopted in place.
  (db) =>
    db.exec(`
        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY,
          path TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id),
          status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (status IN (${taskStatuses.map((status) => `'${status}'`).join(', ')})),
          created_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS task_events (
          task_id TEXT NOT NULL REFERENCES tasks(id),
          sequence INTEGER NOT NULL CHECK (sequence >= 1),
          type TEXT NOT NULL CHECK (length(type) > 0),
          payload TEXT NOT NULL CHECK (json_valid(payload)),
          created_at TEXT NOT NULL,
          PRIMARY KEY (task_id, sequence)
        ) STRICT;

        CREATE TRIGGER IF NOT EXISTS task_events_check_sequence
          BEFORE INSERT ON task_events
          WHEN NEW.sequence != COALESCE((
            SELECT MAX(sequence) FROM task_events WHERE task_id = NEW.task_id
          ), 0) + 1
        BEGIN
          SELECT RAISE(ABORT, 'Use the next event sequence for this task');
        END;

        CREATE TRIGGER IF NOT EXISTS task_events_no_update
          BEFORE UPDATE ON task_events
        BEGIN
          SELECT RAISE(ABORT, 'Task events are append-only');
        END;

        CREATE TRIGGER IF NOT EXISTS task_events_no_delete
          BEFORE DELETE ON task_events
        BEGIN
          SELECT RAISE(ABORT, 'Task events are append-only');
        END;

        CREATE TABLE IF NOT EXISTS file_index (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id),
          relative_path TEXT NOT NULL CHECK (length(relative_path) > 0),
          location_kind TEXT NOT NULL CHECK (location_kind IN ('line', 'page')),
          start_position INTEGER NOT NULL CHECK (start_position >= 1),
          end_position INTEGER NOT NULL CHECK (
            end_position >= start_position
            AND (location_kind = 'line' OR end_position = start_position)
          ),
          PRIMARY KEY (workspace_id, relative_path, location_kind, start_position, end_position)
        ) STRICT;
  `),
  // Version 2: per-workspace consent to send data to the model, append-only for audit.
  (db) =>
    db.exec(`
        CREATE TABLE consent_events (
          id INTEGER PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id),
          action TEXT NOT NULL CHECK (action IN ('granted', 'revoked')),
          disclosure_version INTEGER NOT NULL CHECK (disclosure_version >= 1),
          created_at TEXT NOT NULL
        ) STRICT;

        CREATE INDEX consent_events_by_workspace ON consent_events (workspace_id, id);

        CREATE TRIGGER consent_events_no_update
          BEFORE UPDATE ON consent_events
        BEGIN
          SELECT RAISE(ABORT, 'Consent events are append-only');
        END;

        CREATE TRIGGER consent_events_no_delete
          BEFORE DELETE ON consent_events
        BEGIN
          SELECT RAISE(ABORT, 'Consent events are append-only');
        END;
  `),
  // Version 3: keep the template and request with the task, so a task can be resumed
  // after a restart without asking the user to retype it.
  (db) =>
    db.exec(`
        ALTER TABLE tasks ADD COLUMN template TEXT NOT NULL DEFAULT 'weekly_report'
          CHECK (template IN ('weekly_report', 'meeting_followup'));
        ALTER TABLE tasks ADD COLUMN request TEXT NOT NULL DEFAULT '';
  `),
  // Version 4: old location-only rows are replaced on the first sync. The FTS
  // rowid is explicit so VACUUM cannot break the relation to file_index.
  (db) =>
    db.exec(`
        CREATE TABLE indexed_files (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id),
          relative_path TEXT NOT NULL,
          stamp TEXT NOT NULL,
          digest TEXT NOT NULL,
          reason TEXT,
          PRIMARY KEY (workspace_id, relative_path)
        ) STRICT;
        ALTER TABLE file_index ADD COLUMN passage_id INTEGER;
        CREATE UNIQUE INDEX file_index_passage ON file_index (passage_id);
        CREATE VIRTUAL TABLE passage_search USING fts5(
          terms, body UNINDEXED, tokenize='unicode61 remove_diacritics 0'
        );
        CREATE TRIGGER file_index_cleanup AFTER DELETE ON file_index
        WHEN OLD.passage_id IS NOT NULL
        BEGIN
          DELETE FROM passage_search WHERE rowid = OLD.passage_id;
        END;
  `)
]

export function migrate(db: Database.Database, steps: readonly Migration[] = migrations): void {
  db.transaction(() => {
    const version: unknown = db.pragma('user_version', { simple: true })
    if (typeof version !== 'number' || version > steps.length) {
      throw new RangeError(`Unsupported database schema version: ${String(version)}`)
    }
    for (const step of steps.slice(version)) step(db)
    db.pragma(`user_version = ${steps.length}`)
  }).immediate()
}

// Main and the Agent host each hold a connection (ADR-0003). WAL lets readers run
// beside the writer; the busy timeout makes a second writer wait instead of failing.
export const busyTimeoutMs = 5_000

export function openDatabase(filename: string): Database.Database {
  const db = new Database(filename, { timeout: busyTimeoutMs })
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    migrate(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
