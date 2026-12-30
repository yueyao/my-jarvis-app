import type { FileKind } from '../../tools/contracts.ts'

export type ExtractedDocument = { kind: 'line' | 'page'; parts: string[] } | { reason: string }

export async function extractDocument(kind: FileKind, bytes: Buffer): Promise<ExtractedDocument> {
  if (kind === 'text') return { kind: 'line', parts: bytes.toString('utf8').split(/\r?\n/) }
  // PDF.js treats an Electron utilityProcess as a browser. Load the bundled
  // handler explicitly so it needs neither Worker nor a network worker URL.
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    verbosity: 0
  })
  try {
    const pdf = await loading.promise
    const parts: string[] = []
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      // Keep page boundaries unambiguous in the newline-delimited tool response.
      const text = items.flatMap((item) => ('str' in item ? [item.str] : [])).join(' ')
      parts.push(text.replace(/\s+/g, ' ').trim())
      page.cleanup()
    }
    return parts.some(Boolean) ? { kind: 'page', parts } : { reason: 'PDF has no text layer' }
  } catch {
    return { reason: 'PDF could not be read' }
  } finally {
    await loading.destroy()
  }
}
