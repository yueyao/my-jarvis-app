import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import electron from 'electron'
import { discoverTests } from './test-files.mjs'

const coverage = process.argv.includes('--coverage')
if (coverage) rmSync('coverage/v8', { recursive: true, force: true })
for (const [runtime, tests] of discoverTests()) {
  if (!tests.length) continue
  const env = { ...process.env }
  if (runtime === 'electron') env.ELECTRON_RUN_AS_NODE = '1'
  if (coverage) {
    env.NODE_V8_COVERAGE = resolve('coverage/v8', runtime)
    mkdirSync(env.NODE_V8_COVERAGE, { recursive: true })
  }
  execFileSync(
    runtime === 'electron' ? electron : process.execPath,
    ['--test', '--test-reporter=./scripts/ci/test-reporter.mjs', ...tests],
    { env, stdio: 'inherit' }
  )
}
