import type { MockScript } from '../../src/core/llm/mock-provider.ts'

export const pdfDraft = {
  report:
    '# 本周进展\nFen 完成 14 次同步。[brief.pdf:P2]\n# 风险与待决\n暂无\n# 下一步\nDara 将核对重试时间。[brief.pdf:P2]',
  actions: [{ task: '核对重试时间 [brief.pdf:P2]', owner: 'Dara', due: '2026-12-03' }]
}

export const pdfScript: MockScript = {
  steps: [
    { kind: 'tool_call', name: 'submit_plan', args: { steps: ['核对 Fen 简报', '整理周报'] } },
    { kind: 'tool_call', name: 'search_docs', args: { query: 'successful syncs' } },
    { kind: 'tool_call', name: 'read_chunk', args: { path: 'brief.pdf', start: 1, end: 3 } },
    { kind: 'tool_call', name: 'propose_draft', args: pdfDraft }
  ]
}
