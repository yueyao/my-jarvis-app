import { globSync } from 'node:fs'

export function discoverTests() {
  const groups = { node: [], electron: [] }
  const files = globSync(['src/**/*.test.ts', 'eval/**/*.test.ts', 'test/**/*.test.ts'], {
    exclude: ['eval/fixtures/**']
  }).sort()
  if (!files.length) throw new Error('No tests found under src, eval or test')
  for (const file of files) {
    const runtime = file.endsWith('.electron.test.ts') ? 'electron' : 'node'
    groups[runtime].push(file)
  }
  return Object.entries(groups)
}
