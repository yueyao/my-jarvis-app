import { execFileSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse } from 'acorn'
import { convert } from 'ast-v8-to-istanbul'
import istanbul from 'istanbul-lib-coverage'
import { discoverTests } from './test-files.mjs'

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
const base = git(
  'rev-parse',
  '--verify',
  '--end-of-options',
  (process.argv[2] || 'HEAD') + '^{commit}'
).trim()
const splitPaths = (output) => output.split('\0').filter(Boolean)
const scope = ['src/core', 'src/shared', 'src/main/security', 'src/renderer/composables']
const tracked = splitPaths(
  git('diff', '--name-only', '-z', '--no-renames', '--diff-filter=AMT', base, '--', ...scope)
)
const untracked = new Set(
  splitPaths(git('ls-files', '--others', '--exclude-standard', '-z', '--', ...scope))
)

function changedLines(file) {
  if (untracked.has(file)) return () => true
  const diff = git('diff', '--no-renames', '--no-ext-diff', '--unified=0', base, '--', file)
  const ranges = Array.from(
    diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm),
    ([, start, length]) => [Number(start), Number(start) + Number(length ?? 1)]
  )
  return (line) => ranges.some(([start, end]) => start <= line && line < end)
}

function readReports() {
  const scripts = new Map()
  for (const [runtime, tests] of discoverTests()) {
    const loaded = new Set()
    for (const path of globSync(`coverage/v8/${runtime}/*.json`)) {
      const { result } = JSON.parse(readFileSync(path, 'utf8'))
      for (const script of result) {
        if (!script.url.startsWith('file:')) continue
        loaded.add(script.url)
        if (!scripts.has(script.url)) scripts.set(script.url, [])
        scripts.get(script.url).push(script)
      }
    }
    for (const file of tests) {
      if (!loaded.has(pathToFileURL(resolve(file)).href))
        throw new Error(`Missing ${runtime} V8 coverage for ${file}. Run npm run test:coverage.`)
    }
  }
  return scripts
}

async function executableLines(file, reports) {
  // Native type stripping preserves source positions. This is the code V8 profiled.
  const code = stripTypeScriptTypes(readFileSync(file, 'utf8'))
  const ast = parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
    ranges: true
  })
  const path = resolve(file)
  const url = pathToFileURL(path).href
  const unloaded = {
    url,
    functions: [
      {
        functionName: '',
        isBlockCoverage: true,
        ranges: [{ startOffset: 0, endOffset: code.length, count: 0 }]
      }
    ]
  }
  const map = istanbul.createCoverageMap({})
  for (const coverage of reports.get(url) ?? [unloaded]) {
    map.merge(await convert({ ast, code, coverage, wrapperLength: 0 }))
  }
  const coverage = map.fileCoverageFor(path)
  const lines = coverage.getLineCoverage()
  for (const [id, fn] of Object.entries(coverage.fnMap)) {
    lines[fn.decl.start.line] ??= coverage.f[id]
  }
  return lines
}

const reports = readReports()
let covered = 0
let total = 0
for (const file of [...tracked, ...untracked]) {
  if (!file.endsWith('.ts') || file.endsWith('.test.ts') || file.endsWith('.d.ts')) continue
  const changed = changedLines(file)
  const missed = []
  for (const [line, count] of Object.entries(await executableLines(file, reports))) {
    if (!changed(Number(line))) continue
    total++
    if (count > 0) covered++
    else missed.push(line)
  }
  if (missed.length) console.log(`${file} uncovered lines: ${missed.join(', ')}`)
}
const summary = total
  ? `Changed executable line coverage: ${covered}/${total} (${((covered / total) * 100).toFixed(1)}%, required 80%)`
  : 'Changed executable line coverage: N/A (0/0)'
console.log(summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n')
if (covered * 100 < total * 80) process.exitCode = 1
