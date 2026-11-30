import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

// Run this script from the trusted workflow revision, before installing candidate dependencies.
const base = process.argv[2]
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const protectedPaths = [
  '.github/workflows',
  'scripts/ci',
  'CONSTRAINTS.md',
  'AGENTS.md',
  ':(glob)**/eslint.config.*',
  ':(glob)**/tsconfig*.json',
  ':(glob)**/.prettier*',
  ':(glob)**/prettier.config.*',
  ':(glob)**/.npmrc',
  ':(glob)**/.gitleaks*',
  '.gitignore',
  '.gitattributes',
  'electron.vite.config.ts'
]
const changes = git(
  'diff',
  '--cached',
  '--name-only',
  '--no-renames',
  base,
  '--',
  ...protectedPaths
)
if (changes) throw new Error('Candidate changed quality controls:\n' + changes)

const original = JSON.parse(git('show', base + ':package.json'))
const candidate = JSON.parse(git('show', ':package.json'))
for (const key of ['type', 'packageManager', 'prettier', 'overrides']) {
  assert.deepEqual(candidate[key], original[key], 'Protected package.json field changed: ' + key)
}
const qualityCommand =
  /^(?:(?:pre|post)?(?:check|test|format|lint|typecheck|build|pack|setup|rebuild)(?::|$)|(?:pre|post)?install$|(?:pre|post)?prepare$|prepublish$)/
const scripts = (pkg) =>
  Object.fromEntries(Object.entries(pkg.scripts).filter(([name]) => qualityCommand.test(name)))
assert.deepEqual(
  scripts(candidate),
  scripts(original),
  'Protected package.json field changed: scripts'
)
for (const [name, version] of Object.entries(original.devDependencies)) {
  assert.equal(
    candidate.devDependencies?.[name],
    version,
    'Protected tool version changed: ' + name
  )
}

// Tool versions, integrity hashes and transitive packages used for verification come from the trusted lock.
const originalLock = JSON.parse(git('show', base + ':package-lock.json')).packages
const candidateLock = JSON.parse(git('show', ':package-lock.json')).packages
for (const [path, entry] of Object.entries(originalLock)) {
  if (entry.dev || entry.devOptional)
    assert.deepEqual(
      candidateLock[path],
      entry,
      'Protected development dependency changed: ' + path
    )
}
