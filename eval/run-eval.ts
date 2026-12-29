import { parseArgs } from 'node:util'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { evaluate, selectCases } from './evaluate.ts'

const { values } = parseArgs({
  options: {
    provider: { type: 'string', default: 'replay' },
    cases: { type: 'string', default: '01,08,09' },
    characters: { type: 'string' },
    parts: { type: 'string' }
  }
})
const provider = z.enum(['replay', 'deepseek']).parse(values.provider)
const scenarios = selectCases(values.cases)
const budget =
  values.characters || values.parts
    ? {
        characters: z.coerce
          .number()
          .int()
          .min(1)
          .max(500)
          .parse(values.characters ?? 500),
        parts: z.coerce
          .number()
          .int()
          .min(1)
          .max(50)
          .parse(values.parts ?? 20)
      }
    : undefined
if (provider === 'replay') await import('../test/support/network-guard.ts')
if (provider === 'deepseek' && existsSync('.env')) process.loadEnvFile()
const apiKey = process.env.DEEPSEEK_API_KEY
if (provider === 'deepseek' && !apiKey)
  throw new Error('DeepSeek evaluation requires DEEPSEEK_API_KEY')
const results = []
for (const scenario of scenarios) {
  const backend =
    provider === 'deepseek' && apiKey
      ? ({ provider, apiKey } as const)
      : ({ provider: 'replay' } as const)
  const { observations, ...score } = await evaluate(scenario, {
    ...backend,
    ...(budget ? { budget } : {})
  })
  console.log(JSON.stringify(score))
  results.push(provider === 'replay' ? { ...score, observations } : score)
}
mkdirSync('eval/reports', { recursive: true })
const output =
  'eval/reports/' +
  provider +
  '-' +
  (budget ? budget.characters + 'x' + budget.parts : 'default') +
  '.json'
writeFileSync(output, JSON.stringify({ provider, budget, results }, null, 2) + '\n')
console.log(output)
if (results.some((result) => !result.passed)) process.exitCode = 1
