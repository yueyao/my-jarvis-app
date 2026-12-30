-- Schema version 3: workspaces, tasks, append-only task events, a file index and a
-- consent log. Synthetic rows only. See migration-fixtures.electron.test.ts.
PRAGMA user_version = 3;

CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'RUNNING', 'PAUSED', 'AWAITING_APPROVAL', 'COMPLETED', 'REJECTED', 'CANCELLED', 'FAILED')),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE task_events (
  task_id TEXT NOT NULL REFERENCES tasks(id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  type TEXT NOT NULL CHECK (length(type) > 0),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, sequence)
) STRICT;

CREATE TRIGGER task_events_check_sequence
  BEFORE INSERT ON task_events
  WHEN NEW.sequence != COALESCE((
    SELECT MAX(sequence) FROM task_events WHERE task_id = NEW.task_id
  ), 0) + 1
BEGIN
  SELECT RAISE(ABORT, 'Use the next event sequence for this task');
END;

CREATE TRIGGER task_events_no_update
  BEFORE UPDATE ON task_events
BEGIN
  SELECT RAISE(ABORT, 'Task events are append-only');
END;

CREATE TRIGGER task_events_no_delete
  BEFORE DELETE ON task_events
BEGIN
  SELECT RAISE(ABORT, 'Task events are append-only');
END;

CREATE TABLE file_index (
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

ALTER TABLE tasks ADD COLUMN template TEXT NOT NULL DEFAULT 'weekly_report'
  CHECK (template IN ('weekly_report', 'meeting_followup'));
ALTER TABLE tasks ADD COLUMN request TEXT NOT NULL DEFAULT '';

INSERT INTO workspaces VALUES ('ws-1', '/synthetic/workspace', '2026-11-28T00:00:00.000Z');
INSERT INTO tasks VALUES ('task-1', 'ws-1', 'COMPLETED', '2026-11-28T09:00:00.000Z', 'weekly_report', '');
INSERT INTO task_events VALUES ('task-1', 1, 'task_created', '{"status":"PENDING"}', '2026-11-28T09:00:00.000Z');
INSERT INTO file_index VALUES ('ws-1', 'notes.md', 'line', 2, 2);
INSERT INTO consent_events VALUES (1, 'ws-1', 'granted', 1, '2026-11-28T00:05:00.000Z');
