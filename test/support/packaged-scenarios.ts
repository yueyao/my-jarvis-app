import type { MockScript } from '../../src/core/llm/mock-provider.ts'
import type { TemplateId } from '../../src/shared/agent-templates.ts'

const draft = {
  report:
    '# 决议\n批准两天测试。[notes.md:L2]\n# 行动项\n预订实验室。[notes.md:L3]\n# 待确认\n传感器采购仍待确认。[notes.md:L4]',
  actions: [{ task: '预订实验室 [notes.md:L3]', owner: 'Casey', due: '2026-11-30' }]
}

// The host and the repository-level snapshot tests use the same scripted turns.
export const packagedScripts: Record<TemplateId, MockScript> = {
  weekly_report: {
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['查找项目进展', '整理周报'] } },
      { kind: 'tool_call', name: 'search_docs', args: { query: 'duplicate filenames' } },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 2, end: 3 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: {
          report:
            '# 本周进展\n离线导入处理了全部 48 条示例记录。[notes.md:L2]\n# 风险与待决\n暂无\n# 下一步\nMira 将测试重名文件。[notes.md:L3]',
          actions: [{ task: '测试重名文件 [notes.md:L3]', owner: 'Mira', due: '2026-12-01' }]
        }
      }
    ]
  },
  meeting_followup: {
    steps: [
      { kind: 'tool_call', name: 'submit_plan', args: { steps: ['核对会议纪要', '整理行动项'] } },
      { kind: 'tool_call', name: 'search_docs', args: { query: 'approved' } },
      { kind: 'tool_call', name: 'propose_draft', args: draft },
      { kind: 'tool_call', name: 'read_chunk', args: { path: 'notes.md', start: 3, end: 4 } },
      {
        kind: 'tool_call',
        name: 'propose_draft',
        args: { ...draft, actions: [{ task: '预订实验室 [notes.md:L3] [notes.md:L99]' }] }
      },
      { kind: 'tool_call', name: 'propose_draft', args: draft }
    ]
  }
}
