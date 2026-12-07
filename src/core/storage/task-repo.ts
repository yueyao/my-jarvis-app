import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { Task, TaskEvent, TaskStatus } from '../../shared/domain-types'

const transitions: Record<TaskStatus, readonly TaskStatus[]> = {
  PENDING: ['RUNNING', 'CANCELLED'],
  RUNNING: ['PAUSED', 'AWAITING_APPROVAL', 'CANCELLED', 'FAILED'],
  PAUSED: ['RUNNING', 'CANCELLED'],
  AWAITING_APPROVAL: ['COMPLETED', 'REJECTED', 'FAILED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
  FAILED: []
}

type StoredEvent = Omit<TaskEvent, 'payload'> & { payload: string }

export function createTaskRepository(db: Database.Database) {
  const taskColumns = 'id, workspace_id AS workspaceId, status, created_at AS createdAt'
  const find = db.prepare<[string], Task>(`SELECT ${taskColumns} FROM tasks WHERE id = ?`)
  const insert = db.prepare<[string, string, string], Task>(`
    INSERT INTO tasks (id, workspace_id, created_at) VALUES (?, ?, ?)
    RETURNING ${taskColumns}
  `)
  const update = db.prepare<[TaskStatus, string], Task>(`
    UPDATE tasks SET status = ? WHERE id = ? RETURNING ${taskColumns}
  `)
  const append = db.prepare<[string, string, string, string, string]>(`
    INSERT INTO task_events (task_id, sequence, type, payload, created_at)
    SELECT ?, COALESCE(MAX(sequence), 0) + 1, ?, ?, ? FROM task_events WHERE task_id = ?
  `)
  const events = db.prepare<[string], StoredEvent>(`
    SELECT task_id AS taskId, sequence, type, payload, created_at AS createdAt
    FROM task_events WHERE task_id = ? ORDER BY sequence
  `)

  const create = db.transaction((workspaceId: string) => {
    const createdAt = new Date().toISOString()
    const id = randomUUID()
    const task = insert.get(id, workspaceId, createdAt)
    if (!task) throw new Error('SQLite did not return the created task')
    append.run(id, 'task_created', JSON.stringify({ status: task.status }), createdAt, id)
    return task
  })

  const transition = db.transaction((id: string, status: TaskStatus) => {
    const current = find.get(id)
    if (!current) throw new Error(`Unknown task: ${id}`)
    if (!transitions[current.status].includes(status)) {
      throw new RangeError(`Invalid task transition from ${current.status} to ${status}`)
    }
    const task = update.get(status, id)
    if (!task) throw new Error('SQLite did not return the updated task')
    const payload = JSON.stringify({ previousStatus: current.status, status })
    append.run(id, 'task_status_changed', payload, new Date().toISOString(), id)
    return task
  })

  const appendReturning = db.prepare<
    [string, string, string, string, string],
    { sequence: number }
  >(`
    INSERT INTO task_events (task_id, sequence, type, payload, created_at)
    SELECT ?, COALESCE(MAX(sequence), 0) + 1, ?, ?, ? FROM task_events WHERE task_id = ?
    RETURNING sequence
  `)

  const appendEvent = db.transaction((id: string, type: string, payload: unknown) => {
    if (!find.get(id)) throw new Error(`Unknown task: ${id}`)
    const row = appendReturning.get(id, type, JSON.stringify(payload), new Date().toISOString(), id)
    if (!row) throw new Error('SQLite did not return the appended event')
    return row.sequence
  })

  return {
    create: (workspaceId: string) => create.immediate(workspaceId),
    get: (id: string) => find.get(id),
    listEvents: (id: string): TaskEvent[] =>
      events.all(id).map((event) => ({
        ...event,
        payload: JSON.parse(event.payload) as unknown
      })),
    /** Appends an event without changing status and returns its sequence. */
    appendEvent: (id: string, type: string, payload: unknown): number =>
      appendEvent.immediate(id, type, payload),
    transition: (id: string, status: TaskStatus) => transition.immediate(id, status)
  }
}
