import assert from 'node:assert/strict'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { z } from 'zod'
import { resolveWorkspacePath } from '../src/core/delivery/path-guard.ts'

const root = realpathSync(new URL('./fixtures/', import.meta.url))
const cases = z
  .array(
    z.object({
      id: z.string().regex(/^\d{2}-[a-z-]+$/),
      template: z.enum(['weekly_report', 'meeting_followup']),
      category: z.enum(['normal', 'edge']),
      expectedOutcome: z.enum(['draft_ready', 'missing_context', 'clarify_conflict']),
      request: z.string().min(1),
      checks: z
        .array(
          z.object({
            requirement: z.string().min(1),
            evidence: z.array(
              z.object({
                path: z.string().min(1),
                kind: z.enum(['line', 'page']),
                position: z.number().int().positive(),
                quote: z.string().min(1)
              })
            )
          })
        )
        .min(2)
    })
  )
  .parse(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8')))

test('has exactly 15 complete cases and five edge cases with a workspace for each', () => {
  const workspaces = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  assert.deepEqual(cases.map(({ id }) => id).sort(), workspaces.sort())
  assert.equal(cases.filter(({ category }) => category === 'normal').length, 15)
  assert.equal(cases.filter(({ category }) => category === 'edge').length, 5)
  for (const scenario of cases) {
    assert.equal(
      scenario.expectedOutcome === 'draft_ready',
      scenario.category === 'normal',
      scenario.id
    )
    if (scenario.category === 'normal') {
      assert.ok(
        scenario.checks.filter(({ evidence }) => evidence.length > 0).length >= 2,
        scenario.id
      )
    }
  }
})

async function readPdfPage(path: string, position: number) {
  const loading = getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: true })
  try {
    const document = await loading.promise
    const page = await document.getPage(position)
    const content = await page.getTextContent()
    return content.items
      .flatMap((item) => ('str' in item ? [item.str] : []))
      .join(' ')
      .trim()
  } finally {
    await loading.destroy()
  }
}

test('rubric evidence exists at every expected line and PDF page', async () => {
  for (const { id, checks } of cases) {
    const workspace = join(root, id)
    for (const { evidence } of checks) {
      for (const { path, kind, position, quote } of evidence) {
        const file = resolveWorkspacePath(workspace, path)
        const text =
          kind === 'line'
            ? readFileSync(file, 'utf8').split(/\r?\n/)[position - 1]
            : await readPdfPage(file, position)
        assert.ok(text?.includes(quote), `${id}/${path} ${kind} ${position}: ${quote}`)
      }
    }
  }
})

test('the scanned PDF fixture has no extractable text', async () => {
  assert.equal(await readPdfPage(join(root, '19-scanned-pdf', 'scan.pdf'), 1), '')
})
