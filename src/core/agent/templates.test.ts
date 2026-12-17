import { readFileSync, writeFileSync } from 'node:fs'
import { defaultToolGuide } from './host-session.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkDraft, splitSections } from './draft-check.ts'
import { parseCitations, templateRequestSchema } from '../../shared/agent-templates.ts'
import { systemPromptFor, templates } from './templates.ts'

const weekly = `# 本周进展
离线导入处理了全部 48 条示例记录。[notes.md:L2]
# 风险与待决
CSV 导出仍是未批准的提议。[notes.md:L4]
# 下一步
Mira 将在 2026-12-01 前测试重名文件。[notes.md:L3]`

test('parses line and page citations from report text', () => {
  assert.deepEqual(
    parseCitations('完成。[notes.md:L2] 见 [brief.pdf:P3]，再来一次 [notes.md:L2]。'),
    [
      { path: 'notes.md', kind: 'line', position: 2, end: 2 },
      { path: 'brief.pdf', kind: 'page', position: 3, end: 3 },
      { path: 'notes.md', kind: 'line', position: 2, end: 2 }
    ]
  )
  assert.deepEqual(parseCitations('[not a citation]'), [])
  assert.deepEqual(parseCitations('[notes.md:Lx]'), [])
})

test('splits a report into sections keyed by heading text', () => {
  const sections = splitSections(weekly)
  assert.deepEqual([...sections.keys()], ['本周进展', '风险与待决', '下一步'])
  assert.equal(sections.get('本周进展')?.[0], '离线导入处理了全部 48 条示例记录。[notes.md:L2]')
})

test('accepts a weekly report where every evidence line is cited', () => {
  const result = checkDraft(
    {
      report: weekly,
      actions: [{ task: '测试重名文件 [notes.md:L3]', owner: 'Mira', due: '2026-12-01' }]
    },
    'weekly_report'
  )
  assert.deepEqual(result, { ok: true, issues: [] })
})

test('reports missing sections, uncited lines and uncited actions', () => {
  const result = checkDraft(
    {
      report: '# 本周进展\n做了一些事。\n# 下一步\n继续。',
      actions: [{ task: '跟进一下' }]
    },
    'weekly_report'
  )
  assert.equal(result.ok, false)
  assert.deepEqual(result.issues.map((issue) => issue.code).sort(), [
    'missing_section',
    'uncited_action',
    'uncited_line',
    'uncited_line'
  ])
  assert.ok(result.issues.some((issue) => issue.detail.includes('风险与待决')))
})

test('rejects sections that are reordered, repeated or outside the template', () => {
  const report = `# 风险与待决
暂无
# 本周进展
完成导入。[notes.md:L2]
# 下一步
继续验证。[notes.md:L3]
# 本周进展
又做了事情。[notes.md:L4]
# 附注
无`
  const result = checkDraft({ report, actions: [] }, 'weekly_report')
  assert.equal(result.ok, false)
  assert.ok(result.issues.some((issue) => issue.code === 'section_order'))
  assert.ok(result.issues.some((issue) => issue.code === 'unexpected_section'))
  assert.ok(result.issues.some((issue) => issue.code === 'duplicate_section'))
})

test('requires citations in final sections and accepts PDF page citations on actions', () => {
  const report = `# 决议
采纳方案。[brief.pdf:P2]
# 行动项
Mira 负责验证。[notes.md:L3]
# 待确认
负责人待确认。`
  const result = checkDraft(
    { report, actions: [{ task: '核对原始记录 [brief.pdf:P2]' }] },
    'meeting_followup'
  )
  assert.equal(result.ok, false)
  assert.ok(result.issues.some((issue) => issue.code === 'uncited_line'))
  assert.ok(!result.issues.some((issue) => issue.code === 'uncited_action'))
})

test('allows an empty evidence section when it says 暂无', () => {
  const report = `# 决议
采纳离线优先方案。[notes.md:L2]
# 行动项
Mira 负责测试。[notes.md:L3]
# 待确认
暂无`
  assert.deepEqual(
    checkDraft({ report, actions: [] }, 'meeting_followup').issues.map((issue) => issue.code),
    []
  )
})

test('rejects an empty report', () => {
  assert.equal(
    checkDraft({ report: '  ', actions: [] }, 'weekly_report').issues[0]?.code,
    'empty_report'
  )
})

test('each template lists its sections in order and carries the citation rule', () => {
  assert.deepEqual(templates.weekly_report.sections, ['本周进展', '风险与待决', '下一步'])
  assert.deepEqual(templates.meeting_followup.sections, ['决议', '行动项', '待确认'])
  for (const template of Object.values(templates)) {
    assert.match(template.guidance, /\[file\.md:L12\]/)
    assert.match(template.guidance, /\[brief\.pdf:P3\]/)
    for (const section of template.sections) assert.match(template.guidance, new RegExp(section))
  }
})

test('builds a system prompt from the template and the shared tool guide', () => {
  const prompt = systemPromptFor('meeting_followup', 'TOOL GUIDE')
  assert.match(prompt, /TOOL GUIDE/)
  assert.match(prompt, /# 决议/)
  assert.match(prompt, /same language as the user/)
})

test('validates template requests at the boundary', () => {
  assert.equal(
    templateRequestSchema.parse({ template: 'weekly_report', request: '写周报' }).template,
    'weekly_report'
  )
  assert.equal(templateRequestSchema.safeParse({ template: 'other', request: 'x' }).success, false)
  assert.equal(
    templateRequestSchema.safeParse({ template: 'weekly_report', request: '' }).success,
    false
  )
})

test('rejects empty section bodies and text outside the template', () => {
  for (const report of [weekly.replace(/# 下一步[\s\S]*/, '# 下一步\n'), '无引用结论\n' + weekly]) {
    assert.equal(checkDraft({ report, actions: [] }, 'weekly_report').ok, false)
  }
})

test('matches the complete prompts sent by the host for both templates', () => {
  const file = new URL('./templates.test.prompts.json', import.meta.url)
  const prompts = Object.values(templates).map(({ id }) => ({
    id,
    prompt: systemPromptFor(id, defaultToolGuide)
  }))
  if (process.env.UPDATE_SNAPSHOTS === '1')
    writeFileSync(file, JSON.stringify(prompts, null, 2) + '\n')
  assert.deepEqual(prompts, JSON.parse(readFileSync(file, 'utf8')) as unknown)
})
