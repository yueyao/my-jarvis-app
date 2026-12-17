import { planSchema } from '../../shared/agent-events.ts'
import type { Citation } from '../../shared/citations.ts'
import { parseCitations, templateLabels } from '../../shared/agent-templates.ts'
import type { Task, TaskEvent } from '../../shared/domain-types.ts'

// Pure projection of task_events into what the timeline renders (roadmap week 4).
// Nothing here reads Vue or the DOM, so the renderer store and the L1 tests share it.

export type TimelineEntryKind = 'status' | 'step' | 'text' | 'tool' | 'draft' | 'guard'

export interface TimelineEntry {
  key: string
  kind: TimelineEntryKind
  step: number
  title: string
  detail: string
  /** Tool entries only: whether the tool reported success. */
  ok?: boolean
}

export type TimelineCitation = Citation

export interface TimelineView {
  taskId: string
  status: string
  plan: string[]
  templateLabel: string
  entries: TimelineEntry[]
  citations: TimelineCitation[]
  draft: { report: string; actions: number } | null
  lastSequence: number
}

const statusLabels: Record<string, string> = {
  PENDING: '待启动',
  RUNNING: '运行中',
  PAUSED: '已暂停',
  AWAITING_APPROVAL: '待审批',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  CANCELLED: '已取消',
  FAILED: '失败'
}

interface PayloadRecord {
  [key: string]: unknown
}

function asRecord(payload: unknown): PayloadRecord {
  return typeof payload === 'object' && payload !== null ? (payload as PayloadRecord) : {}
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' ? value : fallback
}

/** Shortens tool results for display; the full payload stays in task_events. */
function summarize(value: unknown, limit = 160): string {
  if (value === undefined) return ''
  const text = JSON.stringify(value) ?? ''
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

const toolLabels: Record<string, string> = {
  submit_plan: '提交计划',
  list_files: '列出文件',
  search_docs: '检索文档',
  read_chunk: '读取片段',
  propose_draft: '提交草稿'
}

/** Citations come from the draft; [notes.md:L2-L4] covers a range, [a.md:L2] one line. */
export function citationsIn(report: string): TimelineCitation[] {
  const unique = new Map<string, TimelineCitation>()
  for (const { path, kind, position, end } of parseCitations(report)) {
    const key = JSON.stringify([path, kind, position, end])
    unique.set(key, { path, kind, start: position, end })
  }
  return [...unique.values()]
}

type EntryBody = Omit<TimelineEntry, 'key'>

const label = (map: Record<string, string>, key: unknown) =>
  Object.hasOwn(map, str(key)) ? (map[str(key)] ?? str(key)) : str(key)

function toolResult(payload: PayloadRecord): EntryBody {
  const ok = payload.ok === true
  const error = asRecord(payload.error)
  return {
    kind: 'tool',
    step: num(payload.step),
    title: `${label(toolLabels, payload.name)}：${ok ? '完成' : '失败'}`,
    detail: ok ? summarize(payload.result) : `${str(error.code)} ${str(error.message)}`.trim(),
    ok
  }
}

// One builder per event type; unknown types are skipped by projectTimeline.
const builders: Record<string, (payload: PayloadRecord) => EntryBody> = {
  task_created: (payload) => ({
    kind: 'status',
    step: 0,
    title: payload.template ? `创建任务（${label(templateLabels, payload.template)}）` : '创建任务',
    detail: str(payload.request)
  }),
  task_status_changed: (payload) => ({
    kind: 'status',
    step: 0,
    title: label(statusLabels, payload.status),
    detail: `${label(statusLabels, payload.previousStatus)} → ${label(statusLabels, payload.status)}`
  }),
  step_started: (payload) => ({
    kind: 'step',
    step: num(payload.step),
    title: `第 ${num(payload.step)} 步`,
    detail: ''
  }),
  model_text: (payload) => ({
    kind: 'text',
    step: num(payload.step),
    title: '模型输出',
    detail: str(payload.text)
  }),
  tool_called: (payload) => ({
    kind: 'tool',
    step: num(payload.step),
    title: label(toolLabels, payload.name),
    detail: summarize(payload.args)
  }),
  tool_result: toolResult,
  draft_proposed: (payload) => ({
    kind: 'draft',
    step: num(payload.step),
    title: '草稿已提交',
    detail: `${actionCount(payload)} 条行动项`
  }),
  guard_triggered: (payload) => ({
    kind: 'guard',
    step: num(payload.step),
    title: `护栏触发：${str(payload.guard)}`,
    detail: str(payload.detail)
  })
}

function actionCount(payload: PayloadRecord): number {
  return Array.isArray(payload.actions) ? payload.actions.length : 0
}

function entryFor(event: TaskEvent): TimelineEntry | null {
  const build = Object.hasOwn(builders, event.type) ? builders[event.type] : undefined
  return build ? { key: String(event.sequence), ...build(asRecord(event.payload)) } : null
}

function projectPlan(events: TaskEvent[]): string[] {
  const plan = events.find((event) => event.type === 'plan_created')
  return planSchema.safeParse(plan?.payload).data?.steps ?? []
}

// One model turn can serve several plan items. Only label observed turn boundaries.
function describeTurns(entries: TimelineEntry[], status: Task['status']) {
  const turns = entries.filter((entry) => entry.kind === 'step')
  for (const turn of turns) turn.detail = '已结束'
  const current = turns.at(-1)
  if (!current) return
  if (
    status === 'RUNNING' ||
    status === 'PAUSED' ||
    status === 'FAILED' ||
    status === 'CANCELLED'
  ) {
    current.detail = label(statusLabels, status)
  }
}

/**
 * Builds the timeline from the full event list. Unknown event types are skipped, so
 * older builds keep working when later weeks add new events.
 */
export function projectTimeline(task: Task, events: TaskEvent[]): TimelineView {
  const entries: TimelineEntry[] = []
  let draft: TimelineView['draft'] = null
  for (const event of events) {
    const entry = entryFor(event)
    if (entry) entries.push(entry)
    if (event.type === 'draft_proposed') {
      const payload = asRecord(event.payload)
      draft = { report: str(payload.report), actions: actionCount(payload) }
    }
  }
  describeTurns(entries, task.status)
  const report = draft?.report ?? ''
  return {
    taskId: task.id,
    status: label(statusLabels, task.status),
    plan: projectPlan(events),
    templateLabel: label(templateLabels, task.template),
    entries,
    citations: citationsIn(report),
    draft,
    lastSequence: events.at(-1)?.sequence ?? 0
  }
}
