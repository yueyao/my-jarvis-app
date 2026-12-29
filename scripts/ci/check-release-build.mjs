import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { extractFile, listPackage } from '@electron/asar'

const mac = process.arch === 'x64' ? 'mac' : `mac-${process.arch}`
const testBuild = process.argv[2] === '--test'
const product = testBuild ? 'My Jarvis Test' : 'My Jarvis'
const archive =
  testBuild || !process.argv[2]
    ? resolve(testBuild ? 'dist/test' : 'dist', mac, `${product}.app/Contents/Resources/app.asar`)
    : resolve(process.argv[2])

// Check both directions. If tree shaking, chunk names or markers change, a
// test package must still prove the detector can find the scripted provider.
const markers = ['repeat-last', 'Network access blocked in tests', 'duplicate filenames']
const found = new Set()
const entries = listPackage(archive).map((file) => file.replace(/^\//, ''))
assert.ok(entries.includes('out/main/index.js'), 'Missing packaged main entry')
for (const file of entries) {
  if (!/\.(?:[cm]?js|ts|html|json|map)$/.test(file) || file.startsWith('node_modules/')) continue
  const code = extractFile(archive, file).toString('utf8')
  for (const marker of markers) {
    if (!code.includes(marker)) continue
    assert.ok(testBuild, `Test code leaked into ${file}: ${marker}`)
    found.add(marker)
  }
  if (code.includes('https://api.deepseek.com')) found.add('DeepSeek')
}
assert.deepEqual(
  found,
  new Set(testBuild ? markers : ['DeepSeek']),
  'Unexpected packaged providers'
)
console.log(`${product}: packaged provider isolation verified.`)
