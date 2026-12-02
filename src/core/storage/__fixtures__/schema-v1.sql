-- Database version 1 (week 1) with synthetic rows. Never edit: migration tests start from it.
-- The schema must match what migrations[0] creates; the test compares them.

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

INSERT INTO workspaces (id, path, created_at) VALUES
  ('00000000-0000-4000-8000-000000000001', '/synthetic/示例工作区', '2026-11-28T00:00:00.000Z'),
  ('00000000-0000-4000-8000-000000000002', '/synthetic/second', '2026-11-29T00:00:00.000Z');

INSERT INTO tasks (id, workspace_id, status, created_at) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001',
   'AWAITING_APPROVAL', '2026-11-28T01:00:00.000Z');

INSERT INTO task_events (task_id, sequence, type, payload, created_at) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 1, 'task_created', '{"status":"PENDING"}',
   '2026-11-28T01:00:00.000Z'),
  ('00000000-0000-4000-8000-0000000000a1', 2, 'task_status_changed',
   '{"previousStatus":"PENDING","status":"RUNNING"}', '2026-11-28T01:00:01.000Z'),
  ('00000000-0000-4000-8000-0000000000a1', 3, 'task_status_changed',
   '{"previousStatus":"RUNNING","status":"AWAITING_APPROVAL"}', '2026-11-28T01:00:02.000Z');

INSERT INTO file_index (workspace_id, relative_path, location_kind, start_position, end_position) VALUES
  ('00000000-0000-4000-8000-000000000001', 'notes/周报.md', 'line', 1, 12),
  ('00000000-0000-4000-8000-000000000001', 'papers/synthetic.pdf', 'page', 3, 3);

PRAGMA user_version = 1;
