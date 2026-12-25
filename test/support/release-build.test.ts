import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createPackageWithOptions } from '@electron/asar'

test('the release check rejects test code even in an unpacked host chunk', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'jarvis-asar-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const src = join(root, 'app')
  mkdirSync(join(src, 'out/main/chunks'), { recursive: true })
  writeFileSync(join(src, 'out/main/index.js'), 'https://api.deepseek.com')
  const check = async (name: string) => {
    const archive = join(root, name + '.asar')
    await createPackageWithOptions(src, archive, { unpack: '**/host.js' })
    return spawnSync(process.execPath, ['scripts/ci/check-release-build.mjs', archive], {
      encoding: 'utf8'
    })
  }
  const release = await check('release')
  assert.equal(release.status, 0, release.stderr)
  writeFileSync(join(src, 'out/main/chunks/host.js'), 'repeat-last')
  const leaked = await check('leaked')
  assert.equal(leaked.status, 1)
  assert.match(leaked.stderr, /host\.js/)
})
