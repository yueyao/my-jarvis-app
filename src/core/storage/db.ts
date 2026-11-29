import Database from 'better-sqlite3'
import { taskStatuses } from '../../shared/domain-types.ts'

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
      `)
    })()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
